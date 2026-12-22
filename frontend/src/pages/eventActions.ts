import { api } from '../api/client';
import type { useConfirm } from '../components/ConfirmDialog';

/**
 * Deletes an event after the owner types its name. Returns true if it was deleted.
 * Deleting cannot be undone, so a simple OK/Cancel is not enough.
 */
export async function deleteEventAfterConfirm(
  event: { id: string; title: string },
  confirm: ReturnType<typeof useConfirm>,
): Promise<boolean> {
  const ok = await confirm({
    title: `Delete “${event.title}”?`,
    message: (
      'This deletes the event, all its photos, the client logins and the client’s selection. ' +
      'It cannot be undone. Your original photos on your computer are not touched.'
    ),
    confirmLabel: 'Delete event',
    danger: true,
    typeToConfirm: event.title,
  });
  if (!ok) return false;
  await api(`/events/${event.id}`, { method: 'DELETE' });
  return true;
}
