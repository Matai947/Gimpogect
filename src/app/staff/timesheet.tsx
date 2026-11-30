import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { StaffAccent } from '@/components/member-result';
import { StaffHeader } from '@/components/staff-header';
import { Button, Chip, ChipRow, Row, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { clubById, clubs } from '@/data/mock';
import { fetchShifts, type Shift } from '@/lib/api';
import { saveExcel } from '@/lib/xlsx';
import { useApp, useCanManage, useI18n } from '@/store/app-context';

const ALMATY = 5 * 3600000;
const DAY = 86400000;
const now = () => Date.now();
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
// a shift this long was left open overnight and closed the next morning
const LONG = 18 * 3600000;
const CELL = 36;
const hours = (ms: number) => Math.round(ms / 360000) / 10;

/** The month's timesheet, like the paper «график работы»: one line per administrator, one column per day, the hours of
 *  each shift (by the day it began) and the month's shifts and hours. Built from «Я пришёл» / «Завершить смену». */
export default function StaffTimesheet() {
  const { t } = useI18n();
  const { staff, staffCode } = useApp();
  const canManage = useCanManage();
  const [back, setBack] = useState(0); // 0 = this month, 1 = the one before …
  const [club, setClub] = useState(staff?.clubId ?? 'all');
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const days$ = useRef<ScrollView>(null);

  const d = new Date(now() + ALMATY);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() - back;
  const from = Date.UTC(y, m, 1) - ALMATY;
  const to = Date.UTC(y, m + 1, 1) - ALMATY;
  const days = Math.round((to - from) / DAY);
  const title = `${MONTHS[(m + 12 * 10) % 12]} ${new Date(Date.UTC(y, m, 1)).getUTCFullYear()}`;

  useEffect(() => {
    if (!staffCode) return;
    let live = true;
    fetchShifts(staffCode, Math.min(400, Math.ceil((now() - from) / DAY) + 1)).then((l) => live && setShifts(l ?? []));
    return () => {
      live = false;
    };
  }, [staffCode, from]);

  const rows = useMemo(() => {
    const by = new Map<string, { name: string; cells: (number | 'open' | 'forgot')[]; n: number; ms: number }>();
    for (const s of shifts ?? []) {
      if (s.start < from || s.start >= to || (club !== 'all' && s.clubId !== club)) continue;
      const k = s.staff.trim().toLowerCase();
      const r = by.get(k) ?? { name: s.staff.trim(), cells: Array(days).fill(0), n: 0, ms: 0 };
      const i = Math.floor((s.start - from) / DAY);
      const c = r.cells[i];
      // a day's hours win over a press of «Я пришёл» that was never closed (pressed twice, a phone changed)
      if (s.end) {
        r.ms += s.end - s.start;
        r.cells[i] = (typeof c === 'number' ? c : 0) + (s.end - s.start);
      } else {
        // never closed: still on only if it began within the last day, else forgotten
        const on = !s.auto && now() - s.start < 20 * 3600000;
        if (!c || (c === 'forgot' && on)) r.cells[i] = on ? 'open' : 'forgot';
      }
      by.set(k, r);
    }
    // shifts = days worked, not presses of the button
    for (const r of by.values()) r.n = r.cells.filter(Boolean).length;
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [shifts, from, to, days, club]);

  const cell = (c: number | 'open' | 'forgot') => (c === 'open' ? '•' : c === 'forgot' ? '?' : c ? String(hours(c)).replace('.', ',') : '');
  const clubName = club === 'all' ? t('all_clubs') : (clubById(club)?.name ?? club);

  const exportXlsx = () =>
    saveExcel(
      `График работы ${clubName} ${title}.xlsx`,
      'График',
      [
        [{ v: `График работы • ${clubName} • ${title}`, s: 'title' }],
        [{ v: 'Администратор', s: 'head' }, ...Array.from({ length: days }, (_, i) => ({ v: i + 1, s: 'head' as const })), { v: 'Смен', s: 'head' }, { v: 'Часов', s: 'head' }],
        ...rows.map((r) => [
          { v: r.name, s: 'cell' as const },
          ...r.cells.map((c) => ({ v: typeof c === 'number' ? (c ? hours(c) : '') : cell(c), s: 'cell' as const })),
          { v: r.n, s: 'total' as const },
          { v: hours(r.ms), s: 'total' as const },
        ]),
      ],
      [22, ...Array(days).fill(5), 7, 8],
    );

  if (!canManage)
    return (
      <View style={styles.root}>
        <StaffHeader title={t('ts_title')} />
        <T type="small" color={Colors.textMuted} style={{ padding: Spacing.three }}>
          {t('manager_only')}
        </T>
      </View>
    );

  return (
    <View style={styles.root}>
      <StaffHeader title={t('ts_title')} />
      <ScrollView contentContainerStyle={styles.body}>
        <Row style={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Button title="‹" size="sm" variant="secondary" onPress={() => setBack(back + 1)} />
          <T type="subheading">{title}</T>
          <Button title="›" size="sm" variant="secondary" disabled={back === 0} onPress={() => setBack(back - 1)} />
        </Row>
        {clubs.length > 1 ? (
          <ChipRow>
            <Chip label={t('all_clubs')} active={club === 'all'} onPress={() => setClub('all')} />
            {clubs.map((c) => (
              <Chip key={c.id} label={c.name} active={club === c.id} onPress={() => setClub(c.id)} />
            ))}
          </ChipRow>
        ) : null}
        <T type="small" color={Colors.textMuted}>
          {t('ts_hint')}
        </T>
        {shifts === null ? (
          <T type="small" color={Colors.textMuted}>…</T>
        ) : rows.length === 0 ? (
          <T type="small" color={Colors.textMuted}>{t('rep_shifts_none')}</T>
        ) : (
          <>
            {/* names and totals stay put; only the days scroll sideways */}
            <View style={styles.table}>
              <View>
                <T type="small" style={[styles.name, styles.head]}>{t('ts_admin')}</T>
                {rows.map((r) => (
                  <T key={r.name} type="small" style={styles.name} numberOfLines={1}>{r.name}</T>
                ))}
              </View>
              <ScrollView
                horizontal
                ref={days$}
                style={{ flex: 1 }}
                onContentSizeChange={() => back === 0 && days$.current?.scrollTo({ x: Math.max(0, d.getUTCDate() - 5) * CELL, animated: false })}>
                <View>
                  <View style={styles.tr}>
                    {Array.from({ length: days }, (_, i) => {
                      const wd = new Date(from + ALMATY + i * DAY).getUTCDay();
                      return (
                        <T key={i} type="small" style={[styles.c, styles.head, (wd === 0 || wd === 6) && styles.weekend]}>
                          {i + 1}
                        </T>
                      );
                    })}
                  </View>
                  {rows.map((r) => (
                    <View key={r.name} style={styles.tr}>
                      {r.cells.map((c, i) => (
                        <T key={i} type="small" style={[styles.c, c ? styles.on : null, (c === 'forgot' || (typeof c === 'number' && c > LONG)) && styles.bad]}>
                          {cell(c)}
                        </T>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
              <View>
                <View style={styles.tr}>
                  <T type="small" style={[styles.sum, styles.head]}>{t('ts_shifts')}</T>
                  <T type="small" style={[styles.sum, styles.head]}>{t('ts_hours')}</T>
                </View>
                {rows.map((r) => (
                  <View key={r.name} style={styles.tr}>
                    <T type="small" style={[styles.sum, { fontWeight: '800' }]}>{r.n}</T>
                    <T type="small" style={[styles.sum, { fontWeight: '800' }]}>{String(hours(r.ms)).replace('.', ',')}</T>
                  </View>
                ))}
              </View>
            </View>
            <Button title={t('stk_xlsx')} icon="download-outline" size="sm" variant="secondary" onPress={exportXlsx} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const line = { borderRightWidth: 1, borderBottomWidth: 1, borderColor: Colors.border, height: 34, lineHeight: 33, textAlign: 'center' as const };
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  body: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  table: { flexDirection: 'row', borderTopWidth: 1, borderLeftWidth: 1, borderColor: Colors.border, borderRadius: Radius.sm, backgroundColor: Colors.surface, overflow: 'hidden' },
  tr: { flexDirection: 'row' },
  name: { ...line, width: 92, textAlign: 'left', paddingHorizontal: 6 },
  c: { ...line, width: CELL },
  sum: { ...line, width: 48 },
  head: { fontWeight: '800', backgroundColor: 'rgba(217,100,58,0.12)' },
  weekend: { color: StaffAccent },
  on: { fontWeight: '700' },
  bad: { color: Colors.danger, backgroundColor: 'rgba(220,38,38,0.08)' },
});
