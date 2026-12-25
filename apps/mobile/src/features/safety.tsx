import type { components } from '@hobbi/api-client';
import { router } from 'expo-router';
import { Button } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

type TargetType = components['schemas']['ReportTargetType'];

/** Opens E27 for a person or a piece of content. */
export function openReport(targetType: TargetType, targetId: string) {
  router.push({ pathname: '/report', params: { targetType, targetId } });
}

export function ReportButton({ targetType, targetId, testID }: { targetType: TargetType; targetId: string; testID?: string }) {
  const { m, f } = useI18n();
  return (
    <Button
      variant="ghost"
      title={m.safety.report}
      accessibilityLabel={f(m.safety.reportTitle, { target: m.safety.targets[targetType] })}
      onPress={() => openReport(targetType, targetId)}
      testID={testID ?? 'report'}
    />
  );
}
