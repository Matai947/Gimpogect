import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, Row, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { clubs, formatPrice } from '@/data/mock';
import { fetchOneFitPays, saveOneFitPay, type OneFitPay } from '@/lib/api';
import { useApp, useI18n } from '@/store/app-context';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const now = () => Date.now();

/** Manager and owner: at the month's end, type what 1Fit paid each club (from 1Fit's statement). Shown with the month's
 *  1Fit visits and the price of one visit; the sums go into the period's profit. Opens on last month until the 10th. */
export function OneFitPayEditor({ accent }: { accent: string }) {
  const { t } = useI18n();
  const { staffCode, remote } = useApp();
  const d = new Date(now() + 5 * 3600000);
  const [back, setBack] = useState(d.getUTCDate() <= 10 ? 1 : 0);
  const [pays, setPays] = useState<OneFitPay[]>([]);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1));
  const month = first.toISOString().slice(0, 7);

  useEffect(() => {
    if (!staffCode) return;
    let live = true;
    fetchOneFitPays(staffCode).then((l) => live && l && setPays(l));
    return () => {
      live = false;
    };
  }, [staffCode]);

  const save = async (clubId: string) => {
    const amount = Number(typed[clubId] ?? '');
    setBusy(clubId);
    const ok = await saveOneFitPay(staffCode, { clubId, month, amount });
    setBusy('');
    if (!ok) return;
    setPays((l) => [...l.filter((p) => !(p.clubId === clubId && p.month === month)), ...(amount ? [{ clubId, month, amount, by: '', ts: now() }] : [])]);
    setTyped((x) => ({ ...x, [clubId]: '' }));
  };

  return (
    <View style={styles.card}>
      <T type="subheading">{t('of_pay_title')}</T>
      <Row style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Button title="‹" size="sm" variant="secondary" onPress={() => setBack(back + 1)} />
        <T type="body" style={{ fontWeight: '700' }}>
          {MONTHS[first.getUTCMonth()]} {first.getUTCFullYear()}
        </T>
        <Button title="›" size="sm" variant="secondary" disabled={back === 0} onPress={() => setBack(back - 1)} />
      </Row>
      {clubs.map((c) => {
        const visits = remote.flatMap((r) => r.onefit ?? []).filter((v) => v.c === c.id && v.d.startsWith(month)).length;
        const paid = pays.find((p) => p.clubId === c.id && p.month === month)?.amount;
        const v = typed[c.id] ?? '';
        return (
          <View key={c.id} style={styles.club}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T type="small" style={{ fontWeight: '700' }}>{c.name}</T>
              <T type="small" color={Colors.textSecondary}>{t('of_pay_visits', { n: visits })}</T>
            </Row>
            {paid ? (
              <T type="body" color={accent} style={{ fontWeight: '800' }}>
                {formatPrice(paid)}
                {visits ? <T type="small" color={Colors.textMuted}>{`  ≈ ${formatPrice(Math.round(paid / visits))} ${t('of_pay_per')}`}</T> : null}
              </T>
            ) : (
              <T type="small" color={Colors.danger}>{t('of_pay_none')}</T>
            )}
            <Row>
              <TextInput
                value={v}
                onChangeText={(x) => setTyped({ ...typed, [c.id]: x.replace(/\D/g, '').slice(0, 9) })}
                placeholder={paid ? t('of_pay_fix') : t('of_pay_ph')}
                placeholderTextColor={Colors.textMuted}
                keyboardType="number-pad"
                style={styles.input}
              />
              <Button title={t('save')} size="sm" disabled={!v || busy === c.id} onPress={() => save(c.id)} />
            </Row>
          </View>
        );
      })}
      <T type="small" color={Colors.textMuted}>{t('of_pay_hint')}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.two, padding: Spacing.three, borderRadius: Radius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  club: { gap: 6, padding: Spacing.two, borderRadius: Radius.md, backgroundColor: Colors.background },
  input: { flex: 1, minWidth: 0, height: 40, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 10, color: Colors.text, fontSize: 16, backgroundColor: Colors.surface },
});
