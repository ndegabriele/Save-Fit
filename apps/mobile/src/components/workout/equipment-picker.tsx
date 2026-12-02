import { Input, Label, TextField } from 'heroui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { ActionButton } from '@/components/ui/action-button';
import { CheckRow } from '@/components/ui/check-row';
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
 * In the sheet, one A–Z list with a tick box per item (Nick, 2026-12-02: the pills were too cluttered):
 * the standard list, plus names the import gave or the user typed that aren't on it, so those can be
 * unticked too. A box at the top adds anything else. Nothing ticked = no equipment.
 */
export function EquipmentPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState('');
  const standard = STANDARD_EQUIPMENT.map((e) => e.label);
  // Names off the standard list stay in the list while the sheet is open, even once unticked.
  const [extras, setExtras] = useState<string[]>([]);
  const custom = uniqueEquipment([...extras, ...value.filter((v) => !standard.some((s) => sameEquipment(s, v)))]);
  const rows = [...standard, ...custom].sort((a, b) => a.localeCompare(b));
  const isOn = (label: string) => value.some((v) => sameEquipment(v, label));

  const toggle = (label: string) => {
    if (isOn(label)) onChange(value.filter((v) => !sameEquipment(v, label)));
    else onChange(uniqueEquipment([...value, label]));
  };
  const add = () => {
    const name = other.trim();
    if (!name) return;
    // A typed name that is on the list selects that pill instead of adding a near-copy.
    const label = standardEquipment(name);
    if (!isOn(name)) onChange(uniqueEquipment([...value, label]));
    if (!standard.includes(label)) setExtras((x) => uniqueEquipment([...x, label]));
    setOther('');
  };
  const close = () => {
    add();
    setOpen(false);
    setExtras([]);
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
          <View className="rounded-[24px] bg-surface-secondary">
            {rows.map((r, i) => (
              <CheckRow key={r} label={r} checked={isOn(r)} onToggle={() => toggle(r)} first={i === 0} leading={<EquipmentIcon name={r} size={20} />} />
            ))}
          </View>
        </View>
      </Sheet>
    </View>
  );
}
