// Keep expensive SQLite JSON projections off Next's request thread.
import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData } from "node:worker_threads";
import { win32 } from "node:path";

const { file, bounds, previous } = workerData;
const entries = [];
const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
try {
  db.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 1500; BEGIN");
  const sessions = db.prepare(`
    SELECT s.id, s.directory, s.title, s.time_updated, s.time_busy, s.time_idle,
      (SELECT max(m.seq) FROM session_message m WHERE m.session_id = s.id) AS seq
    FROM session_v2 s
    WHERE s.parent_id IS NULL AND (
      (s.time_updated >= ? AND s.time_updated < ?) OR (s.time_updated >= ? AND s.time_updated < ?)
    )
    ORDER BY s.time_updated DESC, s.id
  `).all(...bounds);

  // OpenCode 2.6.7 projects synthetic messages to the user role. The persistent
  // reminder hook moves clocks and deadlines to system before generation.
  // An ordinary tool result stays a tool; count Shell input only when a message exists.
  const count = db.prepare(`
    WITH messages AS MATERIALIZED (
      SELECT m.seq, m.time_created, CASE m.type
        WHEN 'user' THEN 'manual'
        WHEN 'synthetic' THEN CASE
          WHEN json_type(m.data, '$.metadata."openai.persistent-reminder"') IS NOT NULL THEN NULL
          WHEN json_extract(m.data, '$.metadata.source') = 'shell' THEN 'shell-return'
          ELSE 'context' END
        WHEN 'shell' THEN CASE WHEN json_type(m.data, '$.metadata.background') IS NOT 'true' THEN 'shell' END
        WHEN 'skill' THEN 'context'
        WHEN 'location-switched' THEN 'context'
        WHEN 'assistant' THEN CASE
          WHEN json_extract(m.data, '$.error') IS NOT NULL OR json_extract(m.data, '$.finish') = 'error'
            THEN 'failed'
          ELSE
          CASE json_extract(m.data, '$.finish')
            WHEN 'stop' THEN CASE WHEN EXISTS (
              SELECT 1 FROM session_part p WHERE p.message_id = m.id AND p.type = 'text'
            ) THEN 'final' END
            WHEN 'tool-calls' THEN CASE WHEN EXISTS (
              SELECT 1 FROM session_part p WHERE p.message_id = m.id AND p.type IN ('tool', 'text')
            ) THEN 'step' END
          END END
      END AS kind
      FROM session_message m WHERE m.session_id = ?
    ), first_reply AS (
      SELECT min(seq) AS seq FROM messages
      WHERE kind IN ('step', 'final') AND seq > (SELECT min(seq) FROM messages WHERE kind = 'manual')
    ), requests AS (
      SELECT seq, time_created FROM messages WHERE kind = 'manual' AND seq < (SELECT seq FROM first_reply)
    ), first_request AS (
      -- Keep queued inputs together, dropping failed attempts preceding a new submission.
      SELECT seq, time_created FROM requests WHERE seq > coalesce((
        SELECT max(seq) FROM messages WHERE kind = 'failed' AND seq < (SELECT max(seq) FROM requests)
      ), -1) ORDER BY seq LIMIT 1
    )
    SELECT
      (SELECT time_created FROM first_request) AS firstAt,
      count(*) FILTER (WHERE kind IN ('manual', 'shell', 'shell-return', 'context')) AS users,
      count(*) FILTER (WHERE kind = 'manual') AS manual,
      count(*) FILTER (WHERE kind IN ('shell', 'shell-return')) AS shell,
      count(*) FILTER (WHERE kind = 'shell-return') AS shellReturns,
      count(*) FILTER (WHERE kind IN ('step', 'final')) AS answers,
      count(*) FILTER (WHERE kind = 'final') AS finals,
      (SELECT count(DISTINCT p.call_id) FROM session_part p JOIN session_message m ON m.id = p.message_id
         WHERE p.session_id = ? AND p.type = 'tool'
           AND m.seq >= (SELECT seq FROM first_request)
           AND json_extract(p.data, '$.state.status') IN ('completed', 'error')
       ) AS tools
    FROM messages WHERE seq >= (SELECT seq FROM first_request)
  `);
  for (const s of sessions) {
    // time_busy is the last start timestamp, not a boolean busy flag.
    const busy = s.time_busy != null && (s.time_idle == null || s.time_busy > s.time_idle);
    const stamp = `${s.time_updated}:${s.time_idle}:${s.seq}`;
    const cached = previous.get(s.id);
    const totals = !busy && cached?.stamp === stamp && cached.totals.firstAt != null && cached.totals.shellReturns != null
      ? cached.totals : count.get(s.id, s.id);
    if (totals.firstAt == null || !totals.answers) continue;
    entries.push({
      id: s.id, title: s.title?.trim() || "未命名会话",
      project: win32.basename(s.directory || "") || "未命名项目",
      updated: s.time_updated, running: busy, totals, stamp: busy ? null : stamp,
    });
  }
  db.exec("COMMIT");
} finally {
  db.close();
}
// Once the caller sees a result it may immediately remove a temporary database.
parentPort.postMessage(entries);
