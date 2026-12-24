import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, View } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { Button, Text } from './ui';

/**
 * A date (and optionally time) value with the platform picker: iOS shows the compact system control
 * inline; Android opens the date dialog, then the time dialog. The value is a local wall-clock Date.
 */
export function DateTimeField({ label, value, onChange, mode = 'datetime', testID }: { label: string; value: Date; onChange: (d: Date) => void; mode?: 'date' | 'datetime' | 'time'; testID?: string }) {
  const { m, formatDateTime } = useI18n();
  const shown = formatDateTime(value.toISOString(), mode === 'date' ? { dateStyle: 'medium' } : mode === 'time' ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' });
  if (Platform.OS === 'ios')
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 48 }}>
        <Text weight="semibold" size="s">
          {label}
        </Text>
        <DateTimePicker value={value} mode={mode} display="compact" onChange={(_, d) => d && onChange(d)} accessibilityLabel={label} testID={testID} />
      </View>
    );
  const openTime = (base: Date) =>
    DateTimePickerAndroid.open({ value: base, mode: 'time', is24Hour: true, onChange: (e, t) => e.type === 'set' && t && onChange(t) });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 48 }}>
      <View style={{ flex: 1 }}>
        <Text weight="semibold" size="s">
          {label}
        </Text>
        <Text testID={testID}>{shown}</Text>
      </View>
      <Button
        variant="secondary"
        title={m.native.pickDate}
        accessibilityLabel={`${label}: ${shown}`}
        onPress={() =>
          mode === 'time'
            ? openTime(value)
            : DateTimePickerAndroid.open({
                value,
                mode: 'date',
                onChange: (e, d) => {
                  if (e.type !== 'set' || !d) return;
                  const next = new Date(d);
                  next.setHours(value.getHours(), value.getMinutes(), 0, 0);
                  onChange(next);
                  if (mode === 'datetime') openTime(next);
                },
              })
        }
      />
    </View>
  );
}
