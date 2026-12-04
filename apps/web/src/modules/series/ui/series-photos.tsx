// The series' photos as an ordered list: drag a photo onto another to move it there,
// or use the ↑/↓ buttons (keyboard and screen-reader users can't drag).
// Native HTML drag and drop: no library, and nothing to ship for one sortable list.
'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { movePhoto, removePhoto } from '@/modules/series/actions/series';
import { moveItem } from '@/modules/series/utils/move';

type Photo = { id: string; title: string | null; thumb: string | null };

export function SeriesPhotos({ seriesId, photos }: { seriesId: string; photos: Photo[] }) {
  // Shows the new order at once, while the action saves it. When the transition
  // ends, React drops the optimistic value and uses `photos` again: the fresh order
  // from refresh() on success, the old one on failure (an automatic rollback).
  const [order, setOrder] = useOptimistic(photos);
  const [, startTransition] = useTransition();
  // Index of the photo being dragged. State, not a ref: it styles the dragged item.
  const [dragged, setDragged] = useState<number | null>(null);
  const [error, setError] = useState('');

  function move(from: number, to: number) {
    const photo = order[from];
    if (!photo || from === to || to < 0 || to >= order.length) {
      return;
    }

    setError('');
    startTransition(async () => {
      setOrder(moveItem(order, from, to).order);
      try {
        await movePhoto(seriesId, photo.id, to);
      } catch {
        setError('Could not save the new order. Reload and try again.');
      }
    });
  }

  function remove(photoId: string) {
    setError('');
    startTransition(async () => {
      setOrder(order.filter((p) => p.id !== photoId));
      try {
        await removePhoto(seriesId, photoId);
      } catch {
        setError('Could not remove the photo. Reload and try again.');
      }
    });
  }

  if (order.length === 0) {
    return <p>No photos yet. Add some below.</p>;
  }

  return (
    <>
      <ol style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
        {order.map((p, i) => (
          // jsx-a11y wants drag handlers on interactive elements; the buttons below
          // are the accessible way to reorder, dragging is a mouse shortcut.
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
          <li
            key={p.id}
            draggable
            onDragStart={() => setDragged(i)}
            onDragEnd={() => setDragged(null)}
            // preventDefault on dragover is what marks the item as a drop target.
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== null) {
                move(dragged, i);
              }

              setDragged(null);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'grab',
              opacity: dragged === i ? 0.4 : 1,
            }}
          >
            {p.thumb ? (
              // Plain <img>, not next/image: the thumbnail is already a 480 px WebP.
              // draggable={false}: otherwise the browser drags the image file instead
              // of the list item.
              // oxlint-disable-next-line nextjs/no-img-element
              <img
                src={p.thumb}
                alt=""
                width={96}
                height={64}
                draggable={false}
                style={{ objectFit: 'cover' }}
              />
            ) : (
              <span style={{ width: 96 }}>processing</span>
            )}
            <span style={{ flex: 1 }}>{p.title ?? 'Untitled'}</span>
            <button
              type="button"
              onClick={() => move(i, i - 1)}
              disabled={i === 0}
              aria-label={`Move ${p.title ?? 'photo'} up`}
            >
              ↑
            </button>
            <button
              type="button"
              onClick={() => move(i, i + 1)}
              disabled={i === order.length - 1}
              aria-label={`Move ${p.title ?? 'photo'} down`}
            >
              ↓
            </button>
            <button type="button" onClick={() => remove(p.id)}>
              Remove
            </button>
          </li>
        ))}
      </ol>
      <output>{error}</output>
    </>
  );
}
