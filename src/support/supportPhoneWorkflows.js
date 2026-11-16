import { randomUUID } from 'node:crypto';
import { withTransaction } from '../database/openDatabase.js';

export function createSupportPhoneWorkflows({
  db, agencyId, clock, now, permitted, admin, expire, row, verification, detail, event, fields, choice, fail,
}) {
  function callControl(id, input, user) {
    permitted(user);
    expire();
    const action = choice(input?.action, ['start', 'hold', 'resume', 'warm_transfer', 'end']);
    fields(input, action === 'warm_transfer' ? ['action', 'assignedTo'] : ['action']);
    const item = row(id);
    if (item.channel !== 'phone') fail(400, 'support_phone_required', 'Practice call controls are only available for phone interactions.');
    if (item.status === 'resolved') fail(409, 'support_resolved', 'Reopen this interaction first.');
    if (item.status === 'escalated') admin(user);
    if (item.category === 'legal_notice') admin(user);
    if (item.category !== 'general' && !verification(item, user)) {
      fail(403, 'support_verification_required', 'Verify synthetic identity and authority before using private interaction controls.');
    }
    if (action === 'start' && user.role !== 'admin' && item.assigned_to !== user.id) {
      fail(403, 'support_assignment_required', 'Assign this phone interaction to yourself before starting its practice call.');
    }
    const at = now();
    withTransaction(db, () => {
      const current = db.prepare(`SELECT * FROM support_calls
        WHERE interaction_id = ? ORDER BY started_at DESC LIMIT 1`).get(id);
      if (action === 'start') {
        if (current && current.state !== 'practice_ended') {
          fail(409, 'support_call_already_active', 'End the current practice call before starting another.');
        }
        const callId = randomUUID();
        db.prepare(`INSERT INTO support_calls
          (id, interaction_id, state, assigned_to, started_at, updated_at, ended_at)
          VALUES (?, ?, 'practice_connected', ?, ?, ?, NULL)`)
          .run(callId, id, item.assigned_to ?? user.id, at, at);
      } else {
        if (!current || current.state === 'practice_ended') {
          fail(409, 'support_call_not_active', 'Start a practice call before using call controls.');
        }
        if (user.role !== 'admin' && current.assigned_to !== user.id) {
          fail(403, 'support_assignment_required', 'Only the assigned worker or an administrator may control this practice call.');
        }
        if (action === 'hold') {
          if (current.state !== 'practice_connected') fail(409, 'support_call_not_connected', 'Only an active practice call can be put on hold.');
          db.prepare(`UPDATE support_calls SET state = 'practice_held', updated_at = ? WHERE id = ?`).run(at, current.id);
        } else if (action === 'resume') {
          if (current.state !== 'practice_held') fail(409, 'support_call_not_held', 'Only a held practice call can be resumed.');
          db.prepare(`UPDATE support_calls SET state = 'practice_connected', updated_at = ? WHERE id = ?`).run(at, current.id);
        } else if (action === 'warm_transfer') {
          if (current.state !== 'practice_connected') fail(409, 'support_call_not_connected', 'Resume the practice call before transferring it.');
          const targetId = input.assignedTo;
          if (!Number.isSafeInteger(targetId) || targetId === user.id
            || !db.prepare('SELECT 1 FROM staff_users WHERE id = ? AND disabled_at IS NULL').get(targetId)) {
            fail(400, 'support_invalid_assignee', 'Choose another active staff member in this agency.');
          }
          if (user.role !== 'admin' && current.assigned_to !== user.id) {
            fail(403, 'support_assignment_required', 'Only the assigned worker or an administrator may transfer this practice call.');
          }
          db.prepare('UPDATE support_interactions SET assigned_to = ?, status = ?, queue = ? WHERE id = ?')
            .run(targetId, 'awaiting_human', item.queue, id);
          db.prepare('UPDATE support_calls SET assigned_to = ?, updated_at = ? WHERE id = ?')
            .run(targetId, at, current.id);
          db.prepare('DELETE FROM support_verifications WHERE interaction_id = ?').run(id);
        } else if (action === 'end') {
          db.prepare(`UPDATE support_calls SET state = 'practice_ended', updated_at = ?, ended_at = ? WHERE id = ?`)
            .run(at, at, current.id);
        }
      }
      event(item, user, `call_${action}`, null, 'practice_only');
    });
    return detail(id, user);
  }

  function appointmentControl(id, input, user) {
    permitted(user);
    expire();
    const action = choice(input?.action, ['schedule', 'cancel']);
    fields(input, action === 'schedule' ? ['action', 'scheduledAt'] : ['action']);
    const item = row(id);
    if (item.channel !== 'phone') fail(400, 'support_phone_required', 'Callback reminders are only available for phone interactions.');
    if (item.status === 'resolved') fail(409, 'support_resolved', 'Reopen this interaction first.');
    if (item.status === 'escalated' || item.category === 'legal_notice') admin(user);
    if (item.category !== 'general' && !verification(item, user)) {
      fail(403, 'support_verification_required', 'Verify synthetic identity and authority before scheduling a private callback.');
    }
    if (user.role !== 'admin' && item.assigned_to !== user.id) {
      fail(403, 'support_assignment_required', 'Assign this phone interaction to yourself before managing its callback reminder.');
    }
    const activeCall = db.prepare(`SELECT 1 FROM support_calls
      WHERE interaction_id = ? AND state IN ('practice_connected', 'practice_held')`).get(id);
    if (activeCall) fail(409, 'support_call_active', 'End the practice call before changing its callback reminder.');

    const at = now();
    withTransaction(db, () => {
      const current = db.prepare(`SELECT * FROM support_callback_appointments
        WHERE interaction_id = ? AND status = 'scheduled'`).get(id);
      if (action === 'schedule') {
        const scheduledAt = input.scheduledAt;
        if (typeof scheduledAt !== 'string'
          || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scheduledAt)) {
          fail(400, 'invalid_callback_time', 'Choose a valid callback date and time.');
        }
        const target = new Date(scheduledAt);
        const delay = target.getTime() - clock().getTime();
        if (!Number.isFinite(target.getTime()) || target.toISOString() !== scheduledAt
          || delay <= 0 || delay > 6 * 86400000) {
          fail(400, 'invalid_callback_time', 'Choose a callback time within the next 6 days.');
        }
        if (current) fail(409, 'callback_already_scheduled', 'Cancel the existing callback reminder before scheduling another.');
        const callbackAssignee = item.assigned_to ?? user.id;
        if (!db.prepare('SELECT 1 FROM staff_users WHERE id = ? AND disabled_at IS NULL').get(callbackAssignee)) {
          fail(400, 'support_invalid_assignee', 'Assign the callback to active staff in this agency.');
        }
        db.prepare(`INSERT INTO support_callback_appointments
          (id, interaction_id, scheduled_at, status, assigned_to, created_by, created_at, updated_at)
          VALUES (?, ?, ?, 'scheduled', ?, ?, ?, ?)`)
          .run(randomUUID(), id, scheduledAt, callbackAssignee, user.id, at, at);
      } else {
        if (!current) fail(409, 'callback_not_scheduled', 'There is no scheduled callback reminder to cancel.');
        if (user.role !== 'admin' && current.assigned_to !== user.id) {
          fail(403, 'support_assignment_required', 'Only the assigned staff member or an administrator may cancel this callback reminder.');
        }
        db.prepare(`UPDATE support_callback_appointments SET status = 'cancelled', updated_at = ? WHERE id = ?`)
          .run(at, current.id);
      }
      event(item, user, action === 'schedule' ? 'callback_scheduled' : 'callback_cancelled', null, 'practice_only');
    });
    return detail(id, user);
  }

  return { callControl, appointmentControl };
}
