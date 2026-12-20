
import React from 'react';
import {
  CalendarDays,
  Users,
  ArrowRight,
  Gift,
  Pencil,
  Archive
} from 'lucide-react';

function StatusPill({ status }) {
  const labels = {
    draft: 'Draft',
    registration_open: 'Registration Open',
    registration_closed: 'Registration Closed',
    assignments_generated: 'Assignments Generated',
    reveal_open: 'Reveal Open',
    completed: 'Completed',
    cancelled: 'Cancelled'
  };

  return (
    <span className={`status-pill status-${status}`}>
      {labels[status] || status}
    </span>
  );
}

export default function EventCard({
  event,
  joined,
  onJoin,
  busy,
  isAdmin,
  onChangeStatus,
  onGenerateAssignments,
  onViewAssignments,
  onViewRecipient,
  onEditEvent,
  onArchiveEvent,
  isGenerating = false,
  isLoadingRecipient = false
}) {
  const date = event.event_date
    ? new Date(event.event_date).toLocaleDateString()
    : 'Date to be announced';

  const assignmentsReady =
    event.participant_count >= 2 &&
    event.assignment_count === event.participant_count;

  const canGenerateAssignments = isAdmin &&
    [
      'registration_closed',
      'assignments_generated',
      'reveal_open'
    ].includes(event.status) &&
    !assignmentsReady;

  const canViewAssignments = isAdmin && assignmentsReady;

  const statusOptions = [
    'draft',
    'registration_open',
    'registration_closed',
    'cancelled'
  ];

  if (event.status === 'assignments_generated') {
    statusOptions.push('assignments_generated');
  }

  if (
    assignmentsReady ||
    ['reveal_open', 'completed'].includes(event.status)
  ) {
    statusOptions.push('reveal_open');
  }

  if (['reveal_open', 'completed'].includes(event.status)) {
    statusOptions.push('completed');
  }

  return (
    <article className="event-card">
      <div className="event-top">
        <StatusPill status={event.status} />

        <span className="event-date">
          <CalendarDays size={14} />
          {date}
        </span>
      </div>

      <h3>{event.event_name}</h3>

      <p className="muted">
        {event.description ||
          'A chance to share kindness and strengthen our unity.'}
      </p>

      <div className="event-bottom">
        <span className="small-muted">
          <Users size={15} />
          {event.participant_count ?? 0} approved
        </span>

        {!isAdmin && event.status === 'registration_open' && (
          <button
            className="small-button"
            disabled={joined || busy}
            onClick={() => onJoin(event.id)}
          >
            {joined ? 'Joined' : 'Join event'}
            <ArrowRight size={14} />
          </button>
        )}

        {!isAdmin && event.status !== 'registration_open' && (
          <span className="small-muted">
            {joined ? 'You joined' : 'Registration closed'}
          </span>
        )}

        {!isAdmin && joined && [
          'registration_closed',
          'assignments_generated',
          'reveal_open',
          'completed'
        ].includes(event.status) && (
          <button
            className="small-button gift-recipient-button"
            disabled={busy}
            onClick={() => onViewRecipient(event.id)}
          >
            <Gift size={16} />
            {isLoadingRecipient ? 'Loading recipient...' : 'View My Gift Recipient'}
          </button>
        )}

        {canGenerateAssignments && (
          <button
            className="small-button"
            disabled={busy}
            onClick={() => onGenerateAssignments(event.id)}
          >
            {isGenerating
              ? 'Generating...'
              : ['assignments_generated', 'reveal_open'].includes(event.status)
                ? 'Regenerate Assignments'
                : 'Generate Assignments'}
          </button>
        )}

        {canViewAssignments && (
          <button
            className="small-button"
            disabled={busy}
            onClick={() => onViewAssignments(event.id)}
          >
            View Assignments
          </button>
        )}

        {isAdmin && (
          <>
            <div className="event-admin-actions">
              <button
                type="button"
                className="secondary event-action-button"
                disabled={busy}
                onClick={() => onEditEvent(event)}
              >
                <Pencil size={14} />
                Edit
              </button>
              {event.status !== 'cancelled' && (
                <button
                  type="button"
                  className="secondary event-action-button event-archive-button"
                  disabled={busy}
                  onClick={() => onArchiveEvent(event)}
                  aria-label={`Archive ${event.event_name}`}
                >
                  <Archive size={14} />
                  Archive
                </button>
              )}
            </div>

            <select
              value={event.status}
              onChange={(e) =>
                onChangeStatus(event.id, e.target.value)
              }
              aria-label="Change event status"
            >
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {status.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
    </article>
  );
}
