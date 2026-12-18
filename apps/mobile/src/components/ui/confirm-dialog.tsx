import { Button, Dialog } from 'heroui-native';
import { View } from 'react-native';

/**
 * The one "are you sure?" used everywhere something can't be undone (delete a workout,
 * end a workout, delete a session, discard an import). HIG: confirm destructive actions.
 * `tone="primary"` for an agreement that isn't destructive (the AI consent before the first import),
 * and `link` for a quiet third button (read the privacy policy).
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  link,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  link?: { label: string; onPress: () => void };
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog isOpen={open} onOpenChange={(o) => !o && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content>
          <Dialog.Title>{title}</Dialog.Title>
          {body ? <Dialog.Description>{body}</Dialog.Description> : null}
          <View className="mt-5 gap-3">
            <Button size="lg" variant={tone} onPress={onConfirm}>
              {confirmLabel}
            </Button>
            <Button size="lg" variant="secondary" onPress={onCancel}>
              {cancelLabel}
            </Button>
            {link ? (
              <Button size="lg" variant="ghost" onPress={link.onPress}>
                {link.label}
              </Button>
            ) : null}
          </View>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog>
  );
}
