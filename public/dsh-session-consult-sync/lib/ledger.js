/**
 * dsh-session-consult-sync — durable JSON store for the consult ledger, channels and notes.
 * Atomic full-file writes (temp + rename). Corrupt file: rename to .corrupt-<ts>
 * and start empty (never silently reset without backup). Version field for migrations.
 */
import fs from 'node:fs'
import path from 'node:path'

const LIMITS = { records: 1000, channels: 200, notes: 500, handoffs: 300, pending: 300 }

export class ConsultStore {
  constructor(filePath) {
    this.filePath = filePath
    this.version = 4
    this.records = []   // finished consult ledger entries
    this.channels = []  // open channels: {channelId, targetId, targetTitle, createdAt, lastSeq}
    this.notes = []     // undelivered notes: {noteId, toCallerId, fromTargetId, text, createdAt}
    this.handoffs = []  // task handoffs (see lib/handoff.js)
    this.pending = []   // durable in-flight consults: {threadId, ..., settledAt}
    this.#load()
  }

  #load() {
    try {
      if (!fs.existsSync(this.filePath)) return
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw)
      if (!parsed || !Array.isArray(parsed.records)) {
        this.#quarantine()
        return
      }
      this.version = typeof parsed.version === 'number' ? parsed.version : 1
      this.records = parsed.records.filter((r) => r && typeof r === 'object')
      this.channels = Array.isArray(parsed.channels) ? parsed.channels.filter((c) => c && typeof c === 'object') : []
      this.notes = Array.isArray(parsed.notes) ? parsed.notes.filter((n) => n && typeof n === 'object') : []
      this.handoffs = Array.isArray(parsed.handoffs) ? parsed.handoffs.filter((h) => h && typeof h === 'object') : []
      this.pending = Array.isArray(parsed.pending) ? parsed.pending.filter((p) => p && typeof p === 'object') : []
    } catch {
      this.#quarantine()
    }
  }

  #quarantine() {
    try {
      if (fs.existsSync(this.filePath)) {
        fs.renameSync(this.filePath, this.filePath + `.corrupt-${Date.now()}`)
      }
    } catch { /* best effort */ }
    this.records = []
    this.channels = []
    this.notes = []
    this.handoffs = []
    this.pending = []
  }

  #persist() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const tmp = this.filePath + `.tmp-${process.pid}-${Date.now()}`
      fs.writeFileSync(
        tmp,
        JSON.stringify({
          version: this.version,
          records: this.records,
          channels: this.channels,
          notes: this.notes,
          handoffs: this.handoffs,
          pending: this.pending,
        }),
        'utf8',
      )
      fs.renameSync(tmp, this.filePath)
    } catch { /* best-effort persistence; consult results still return to the caller */ }
  }

  appendRecord(record) {
    this.records.push(record)
    if (this.records.length > LIMITS.records) this.records = this.records.slice(-LIMITS.records)
    this.#persist()
    return record
  }

  recentRecords(limit = 20) {
    return this.records.slice(-limit).reverse()
  }

  /** Find the newest caller that consulted the given target (for consult_note default routing). */
  lastCallerOf(targetId) {
    for (let i = this.records.length - 1; i >= 0; i--) {
      const r = this.records[i]
      if (r?.targetSessionId === targetId && typeof r?.callerSessionId === 'string') return r.callerSessionId
    }
    return null
  }

  upsertChannel(channel) {
    const i = this.channels.findIndex((c) => c.channelId === channel.channelId)
    if (i >= 0) this.channels[i] = { ...this.channels[i], ...channel }
    else this.channels.push(channel)
    if (this.channels.length > LIMITS.channels) this.channels = this.channels.slice(-LIMITS.channels)
    this.#persist()
    return channel
  }

  getChannel(channelId) {
    return this.channels.find((c) => c.channelId === channelId) ?? null
  }

  closeChannel(channelId) {
    const before = this.channels.length
    this.channels = this.channels.filter((c) => c.channelId !== channelId)
    if (this.channels.length !== before) this.#persist()
    return before !== this.channels.length
  }

  channelsOf(targetId) {
    return this.channels.filter((c) => c.targetId === targetId)
  }

  addNote(note) {
    this.notes.push(note)
    if (this.notes.length > LIMITS.notes) this.notes = this.notes.slice(-LIMITS.notes)
    this.#persist()
    return note
  }

  /** Take (and clear) all notes addressed to the caller. */
  takeNotesFor(callerId) {
    const mine = this.notes.filter((n) => n.toCallerId === callerId)
    if (mine.length > 0) {
      this.notes = this.notes.filter((n) => n.toCallerId !== callerId)
      this.#persist()
    }
    return mine
  }

  /** Create or update one handoff record. */
  upsertHandoff(handoff) {
    const i = this.handoffs.findIndex((h) => h.handoffId === handoff.handoffId)
    if (i >= 0) this.handoffs[i] = handoff
    else this.handoffs.push(handoff)
    if (this.handoffs.length > LIMITS.handoffs) {
      // Drop oldest terminal handoffs first.
      const terminal = (h) => ['verified', 'rejected', 'cancelled'].includes(h.state)
      this.handoffs.sort((a, b) => {
        const ta = terminal(a) ? 0 : 1
        const tb = terminal(b) ? 0 : 1
        return ta - tb || String(a.updatedAt ?? '').localeCompare(String(b.updatedAt ?? ''))
      })
      this.handoffs = this.handoffs.slice(-LIMITS.handoffs)
    }
    this.#persist()
    return handoff
  }

  getHandoff(handoffId) {
    return this.handoffs.find((h) => h.handoffId === handoffId) ?? null
  }

  handoffsOf(sessionId) {
    return this.handoffs.filter((h) => h.callerId === sessionId || h.targetId === sessionId)
  }

  /** Create or update one durable in-flight consult record. */
  upsertPending(pendingRecord) {
    const i = this.pending.findIndex((p) => p.threadId === pendingRecord.threadId)
    if (i >= 0) this.pending[i] = pendingRecord
    else this.pending.push(pendingRecord)
    if (this.pending.length > LIMITS.pending) {
      // Drop oldest settled records first.
      this.pending.sort((a, b) => {
        const ta = a.settledAt ? 0 : 1
        const tb = b.settledAt ? 0 : 1
        return ta - tb || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))
      })
      this.pending = this.pending.slice(-LIMITS.pending)
    }
    this.#persist()
    return pendingRecord
  }

  getPending(threadId) {
    return this.pending.find((p) => p.threadId === threadId) ?? null
  }

  /** The open (unsettled) consult whose target is this session, if any. */
  pendingForTarget(sessionId) {
    return this.pending.find((p) => p.targetId === sessionId && !p.settledAt) ?? null
  }

  openPending() {
    return this.pending.filter((p) => !p.settledAt)
  }
}
