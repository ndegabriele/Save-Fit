import { Button, Dialog } from 'heroui-native';
import { View } from 'react-native';

/**
 * The one "are you sure?" used everywhere something can't be undone (delete a workout,
 * end a workout, delete a session, discard an import). HIG: confirm destructive actions.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel?: string;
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
            <Button size="lg" variant="danger" onPress={onConfirm}>
              {confirmLabel}
            </Button>
            <Button size="lg" variant="secondary" onPress={onCancel}>
              {cancelLabel}
            </Button>
          </View>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog>
  );
}
