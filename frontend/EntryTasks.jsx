import React from 'react';

function audienceLabel(kind, destination) {
  if (destination.audience === 'admin') return 'Administration';
  if (destination.audience === 'partner') return 'Partner services';
  if (destination.audience === 'resident') return 'Resident services';
  if (destination.audience === 'staff' || destination.audience.startsWith('qc-')) return 'Staff tools';
  if (kind === 'owner') return 'Platform governance';
  return 'Services';
}

export default function EntryTasks({ experience, onOpen, busy }) {
  const groups = Array.isArray(experience.groups) ? experience.groups : [];
  const visibleGroups = groups.map((group) => ({
    ...group,
    items: (Array.isArray(group.items) ? group.items : [])
      .filter((destination) => !(experience.kind === 'owner' && destination.id === 'owner')),
  })).filter((group) => group.items.length > 0);

  if (!visibleGroups.length) return null;

  return (
    <section className="entry-tasks" aria-label="Your available services">
      {visibleGroups.map((group) => (
        <section className="entry-task-group" key={group.id} aria-labelledby={`entry-group-${group.id}`}>
          <div className="entry-group-heading">
            <p className="workspace-entry-label">Available services</p>
            <h2 id={`entry-group-${group.id}`}>{group.title}</h2>
          </div>
          <div className="workspace-entry-grid">
            {group.items.map((destination) => {
              const isBusy = busy === `destination:${destination.id}`;
              const isStaffAction = destination.audience === 'staff'
                || destination.audience === 'admin'
                || destination.audience.startsWith('qc-');
              return (
                <article className="workspace-entry box entry-task" key={destination.id}>
                  <p className="workspace-entry-label">{audienceLabel(experience.kind, destination)}</p>
                  <h3>{destination.title}</h3>
                  {destination.description && <p>{destination.description}</p>}
                  {isStaffAction ? (
                    <button
                      className="usa-button usa-button--outline button button-secondary"
                      type="button"
                      onClick={() => onOpen(destination)}
                      disabled={Boolean(busy)}
                    >
                      {isBusy ? 'Opening staff tools…' : destination.title}
                    </button>
                  ) : (
                    <a className="usa-button usa-button--outline button button-secondary" href={destination.href}>
                      {destination.title}
                    </a>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </section>
  );
}
