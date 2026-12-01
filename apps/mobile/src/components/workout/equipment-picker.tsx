import { Description, Input, Label, TextField } from 'heroui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { ChoicePill } from '@/components/ui/choice';
import { Plus } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { sameEquipment, STANDARD_EQUIPMENT, standardEquipment, uniqueEquipment } from '@/lib/equipment';

/**
 * Pick an exercise's equipment from the standard list (tap to add or remove), for when the import
 * guessed wrong. Anything else can be typed in; names the import gave that aren't on the list show
 * as their own pills, already selected, so they can be removed too. Nothing selected = no equipment.
 */
export function EquipmentPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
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

  return (
    <View className="gap-3">
      <Label>Equipment</Label>
      <View className="flex-row flex-wrap gap-2">
        {custom.map((c) => (
          <ChoicePill key={`custom-${c}`} label={c} selected onPress={() => toggle(c)} accessibilityLabel={`Remove ${c}`} />
        ))}
        {standard.map((s) => (
          <ChoicePill key={s} label={s} selected={isOn(s)} onPress={() => toggle(s)} />
        ))}
      </View>
      <TextField>
        <View className="flex-row items-center gap-2">
          <View className="flex-1">
            <Input value={other} onChangeText={setOther} placeholder="Something else, e.g. Parallettes" returnKeyType="done" onSubmitEditing={add} />
          </View>
          <RoundButton icon={Plus} label="Add equipment" tone={other.trim() ? 'accent' : 'ghost'} size={44} disabled={!other.trim()} onPress={add} />
        </View>
        <Description>Tap to add or remove. Nothing selected shows as “No equipment”.</Description>
      </TextField>
    </View>
  );
}
