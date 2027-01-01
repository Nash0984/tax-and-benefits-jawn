import React from 'react';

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
            <h2 id={`entry-group-${group.id}`}>{group.title}</h2>
          </div>
          <div className="tasks">
            {group.items.map((destination) => {
              const isBusy = busy === `destination:${destination.id}`;
              const isStaffAction = destination.audience === 'staff'
                || destination.audience === 'admin'
                || destination.audience.startsWith('qc-');
              return (
                isStaffAction ? (
                  <button className="task entry-task" type="button" key={destination.id}
                    onClick={() => onOpen(destination)} disabled={Boolean(busy)}>
                    <strong>{isBusy ? 'Opening…' : destination.title}</strong>
                    {destination.description && <span>{destination.description}</span>}
                  </button>
                ) : (
                  <a className="task entry-task" key={destination.id} href={destination.href}>
                    <strong>{destination.title}</strong>
                    {destination.description && <span>{destination.description}</span>}
                  </a>
                )
              );
            })}
          </div>
        </section>
      ))}
    </section>
  );
}
