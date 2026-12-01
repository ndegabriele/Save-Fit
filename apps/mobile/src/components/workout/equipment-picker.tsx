import { Input, Label, TextField } from 'heroui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { ActionButton } from '@/components/ui/action-button';
import { ChoicePill } from '@/components/ui/choice';
import { Icon } from '@/components/ui/icon';
import { Pencil, Plus } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Sheet } from '@/components/ui/sheet';
import { Tappable } from '@/components/ui/tappable';
import { EquipmentTags } from '@/components/workout/equipment-tag';
import { EquipmentIcon } from '@/components/ui/equipment-icon';
import { sameEquipment, STANDARD_EQUIPMENT, standardEquipment, uniqueEquipment } from '@/lib/equipment';

/**
 * An exercise's equipment: the tags it has now, on a card that opens the picker in a bottom sheet.
 * In the sheet, the standard list (tap to add or remove) for when the import guessed wrong, and a
 * box for anything else. Names the import gave that aren't on the list show as their own pills,
 * already selected, so they can be removed too. Nothing selected = no equipment.
 */
export function EquipmentPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState('');
  const standard = STANDARD_EQUIPMENT.map((e) => e.label);
  const custom = value.filter((v) => !standard.some((s) => sameEquipment(s, v)));
  const isOn = (label: string) => value.some((v) => sameEquipment(v, label));

  const toggle = (label: string) => {
    if (isOn(label)) onChange(value.filter((v) => !sameEquipment(v, label)));
    else onChange(uniqueEquipment([...value, label]));
  };
  const add = () => {
    const name = other.trim();
    if (!name) return;
    // A typed name that is on the list selects that pill instead of adding a near-copy.
    if (!isOn(name)) onChange(uniqueEquipment([...value, standardEquipment(name)]));
    setOther('');
  };
  const close = () => {
    add();
    setOpen(false);
  };

  return (
    <View className="gap-2">
      <Label>Equipment</Label>
      <Tappable onPress={() => setOpen(true)} accessibilityLabel={`Equipment: ${value.length ? value.join(', ') : 'none'}. Edit`}>
        <View className="min-h-14 flex-row items-center gap-3 rounded-[24px] bg-surface p-4 shadow-surface">
          <EquipmentTags items={value} className="flex-1" />
          <Icon icon={Pencil} size={20} color="muted" />
        </View>
      </Tappable>

      <Sheet isOpen={open} onClose={close} title="Equipment" heightRatio={0.8} footer={<ActionButton label="Done" size="lg" onPress={close} />}>
        <View className="gap-5">
          {/* At the top, so the keyboard never covers it. */}
          <TextField>
            <View className="flex-row items-center gap-2">
              <View className="flex-1">
                <Input value={other} onChangeText={setOther} placeholder="Something else, e.g. Parallettes" returnKeyType="done" onSubmitEditing={add} />
              </View>
              <RoundButton icon={Plus} label="Add equipment" tone={other.trim() ? 'accent' : 'ghost'} size={44} disabled={!other.trim()} onPress={add} />
            </View>
          </TextField>
          <View className="flex-row flex-wrap gap-2">
            {custom.map((c) => (
              <ChoicePill key={`custom-${c}`} label={c} selected onPress={() => toggle(c)} accessibilityLabel={`Remove ${c}`} leading={<EquipmentIcon name={c} color="accent-foreground" />} />
            ))}
            {standard.map((s) => (
              <ChoicePill key={s} label={s} selected={isOn(s)} onPress={() => toggle(s)} leading={<EquipmentIcon name={s} color={isOn(s) ? 'accent-foreground' : 'violet'} />} />
            ))}
          </View>
        </View>
      </Sheet>
    </View>
  );
}
