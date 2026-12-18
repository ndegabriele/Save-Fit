import { Button, cn, Dialog } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from './icon';
import { Check } from './icons';
import { Tappable } from './tappable';
import { AppText } from './text';

/**
 * The one "are you sure?" used everywhere something can't be undone (delete a workout,
 * end a workout, delete a session, discard an import). HIG: confirm destructive actions.
 * `tone="primary"` for an agreement that isn't destructive (the AI consent before the first import),
 * and `link` for a quiet third button. `agree` adds a tick box ("I agree to the Terms of use") that
 * must be ticked before the confirm button works; its `link` opens the document.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  link,
  agree,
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
  agree?: { prefix: string; link: string; onLink: () => void; checked: boolean; onToggle: () => void };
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
          {agree ? (
            <View className="mt-5 flex-row items-center gap-3">
              <Tappable
                onPress={agree.onToggle}
                feedback="select"
                accessibilityState={{ checked: agree.checked }}
                accessibilityLabel={`${agree.prefix} ${agree.link}`}
                hitSlop={8}
              >
                <View className={cn('size-6 items-center justify-center rounded-[8px]', agree.checked ? 'bg-accent' : 'border-2 border-muted')}>
                  {agree.checked ? <Icon icon={Check} size={16} color="accent-foreground" /> : null}
                </View>
              </Tappable>
              <AppText variant="body" className="shrink">
                <AppText variant="body" onPress={agree.onToggle}>
                  {agree.prefix}{' '}
                </AppText>
                <AppText variant="body" className="text-violet underline" onPress={agree.onLink} accessibilityRole="link">
                  {agree.link}
                </AppText>
              </AppText>
            </View>
          ) : null}
          <View className="mt-5 gap-3">
            <Button size="lg" variant={tone} onPress={onConfirm} isDisabled={agree ? !agree.checked : false}>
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
