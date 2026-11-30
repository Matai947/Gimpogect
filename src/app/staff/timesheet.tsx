import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Field } from '@/components/admin/fields';
import { StaffAccent } from '@/components/member-result';
import { StaffHeader } from '@/components/staff-header';
import { Button, Chip, ChipRow, Row, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { clubById, clubs } from '@/data/mock';
import { deleteRoster, fetchRoster, fetchShifts, saveRoster, type RosterPerson, type Shift } from '@/lib/api';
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
const num = (h: number) => String(h).replace('.', ',');
const ymd = (ts: number) => new Date(ts + ALMATY).toISOString().slice(0, 10);
/** 2/2: two days on from `start`, two off; a flipped day is the other way round. */
const worksOn = (p: Pick<RosterPerson, 'start' | 'flip'>, date: string) => {
  const k = Math.round((Date.parse(date) - Date.parse(p.start)) / DAY);
  return (k >= 0 && k % 4 < 2) !== p.flip.includes(date);
};

/** The month's timesheet, like the paper «график работы». Administrators: the hours of each shift from «Я пришёл» /
 *  «Завершить смену». Other staff (cleaners and the like): a 2/2 roster the manager keeps, a day flipped by a tap. */
export default function StaffTimesheet() {
  const { t } = useI18n();
  const { staff, staffCode } = useApp();
  const canManage = useCanManage();
  const [back, setBack] = useState(0); // 0 = this month, 1 = the one before …
  const [club, setClub] = useState(staff?.clubId ?? 'all');
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [people, setPeople] = useState<RosterPerson[]>([]);
  const [form, setForm] = useState<{ name: string; job: string; day: string } | null>(null);
  const [sure, setSure] = useState('');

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
    fetchRoster(staffCode).then((l) => live && l && setPeople(l));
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

  const cell = (c: number | 'open' | 'forgot') => (c === 'open' ? '•' : c === 'forgot' ? '?' : c ? num(hours(c)) : '');
  const clubName = club === 'all' ? t('all_clubs') : (clubById(club)?.name ?? club);
  const dates = Array.from({ length: days }, (_, i) => ymd(from + i * DAY));
  const crew = people.filter((p) => club === 'all' || p.clubId === club).sort((a, b) => a.name.localeCompare(b.name));
  const crewDays = (p: RosterPerson) => dates.filter((x) => worksOn(p, x)).length;

  const put = async (p: RosterPerson) => {
    setPeople((l) => l.map((x) => (x.id === p.id ? p : x)));
    if (!(await saveRoster(staffCode, p))) fetchRoster(staffCode).then((l) => l && setPeople(l));
  };
  const flip = (p: RosterPerson, date: string) => put({ ...p, flip: p.flip.includes(date) ? p.flip.filter((x) => x !== date) : [...p.flip, date] });
  const add = async () => {
    if (!form) return;
    const b = { clubId: club === 'all' ? (staff?.clubId ?? clubs[0].id) : club, name: form.name.trim(), job: form.job.trim(), start: dates[Number(form.day) - 1], flip: [] };
    const r = await saveRoster(staffCode, b);
    if (r) {
      setPeople((l) => [...l, { ...b, id: r.id }]);
      setForm(null);
    }
  };
  const remove = async (p: RosterPerson) => {
    if (sure !== p.id) return setSure(p.id);
    if (await deleteRoster(staffCode, p.id)) setPeople((l) => l.filter((x) => x.id !== p.id));
  };

  const exportXlsx = () =>
    saveExcel(
      `График работы ${clubName} ${title}.xlsx`,
      'График',
      [
        [{ v: `График работы • ${clubName} • ${title}`, s: 'title' }],
        [{ v: 'Сотрудник', s: 'head' }, ...dates.map((_, i) => ({ v: i + 1, s: 'head' as const })), { v: 'Смен', s: 'head' }, { v: 'Часов', s: 'head' }],
        ...rows.map((r) => [
          { v: r.name, s: 'cell' as const },
          ...r.cells.map((c) => ({ v: typeof c === 'number' ? (c ? hours(c) : '') : cell(c), s: 'cell' as const })),
          { v: r.n, s: 'total' as const },
          { v: hours(r.ms), s: 'total' as const },
        ]),
        ...crew.map((p) => [
          { v: p.job ? `${p.name} (${p.job})` : p.name, s: 'cell' as const },
          ...dates.map((x) => ({ v: worksOn(p, x) ? 'Р' : '', s: 'cell' as const })),
          { v: crewDays(p), s: 'total' as const },
          { v: '', s: 'total' as const },
        ]),
      ],
      [24, ...Array(days).fill(5), 7, 8],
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

  const today = back === 0 ? d.getUTCDate() : 0;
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

        <T type="subheading" style={{ marginTop: Spacing.two }}>{t('ts_admins')}</T>
        <T type="small" color={Colors.textMuted}>
          {t('ts_hint')}
        </T>
        {shifts === null ? (
          <T type="small" color={Colors.textMuted}>…</T>
        ) : rows.length === 0 ? (
          <T type="small" color={Colors.textMuted}>{t('rep_shifts_none')}</T>
        ) : (
          <Grid
            from={from}
            days={days}
            today={today}
            sums={[t('ts_shifts'), t('ts_hours')]}
            rows={rows.map((r) => ({
              key: r.name,
              name: r.name,
              cells: r.cells.map((c) => ({ text: cell(c), bad: c === 'forgot' || (typeof c === 'number' && c > LONG) })),
              sums: [String(r.n), num(hours(r.ms))],
            }))}
          />
        )}

        <T type="subheading" style={{ marginTop: Spacing.three }}>{t('ts_crew')}</T>
        <T type="small" color={Colors.textMuted}>
          {t('ts_crew_hint')}
        </T>
        {crew.length ? (
          <Grid
            from={from}
            days={days}
            today={today}
            sums={[t('ts_shifts')]}
            onName={(k) => remove(crew.find((p) => p.id === k)!)}
            onCell={(k, i) => flip(crew.find((p) => p.id === k)!, dates[i])}
            rows={crew.map((p) => ({
              key: p.id,
              name: sure === p.id ? `✕ ${t('admin_del_sure')}` : p.name,
              sub: p.job,
              cells: dates.map((x) => ({ text: worksOn(p, x) ? 'Р' : '', bad: p.flip.includes(x) })),
              sums: [String(crewDays(p))],
            }))}
          />
        ) : null}
        {form ? (
          <View style={styles.form}>
            <Field label={t('ts_name')} value={form.name} onChange={(v) => setForm({ ...form, name: v })} placeholder="Гульнара" />
            <Field label={t('ts_job')} value={form.job} onChange={(v) => setForm({ ...form, job: v })} placeholder={t('ts_job_ph')} />
            <Field label={t('ts_first', { m: title })} value={form.day} onChange={(v) => setForm({ ...form, day: v.replace(/\D/g, '').slice(0, 2) })} keyboard="number-pad" placeholder="1" />
            <Row>
              <Button title={t('save')} size="sm" disabled={form.name.trim().length < 2 || !(Number(form.day) >= 1 && Number(form.day) <= days)} onPress={add} />
              <Button title={t('cancel')} size="sm" variant="secondary" onPress={() => setForm(null)} />
            </Row>
          </View>
        ) : (
          <Button title={t('ts_add')} icon="person-add-outline" size="sm" variant="secondary" onPress={() => setForm({ name: '', job: '', day: '1' })} />
        )}

        <Button title={t('stk_xlsx')} icon="download-outline" size="sm" variant="secondary" onPress={exportXlsx} />
      </ScrollView>
    </View>
  );
}

type GridRow = { key: string; name: string; sub?: string; cells: { text: string; bad?: boolean }[]; sums: string[] };

/** Names and totals stay put; only the days scroll sideways. Opens at today. */
function Grid({ from, days, today, rows, sums, onName, onCell }: { from: number; days: number; today: number; rows: GridRow[]; sums: string[]; onName?: (key: string) => void; onCell?: (key: string, i: number) => void }) {
  const { t } = useI18n();
  const ref = useRef<ScrollView>(null);
  return (
    <View style={styles.table}>
      <View>
        <T type="small" style={[styles.c, styles.head, { width: NAME, textAlign: 'left', paddingHorizontal: 6 }]}>{t('ts_admin')}</T>
        {rows.map((r) => (
          <Pressable key={r.key} disabled={!onName} onPress={() => onName?.(r.key)} style={styles.name}>
            <T type="small" numberOfLines={1} style={{ fontWeight: '600', color: r.name.startsWith('✕') ? Colors.danger : undefined }}>{r.name}</T>
            {r.sub ? <T type="small" numberOfLines={1} color={Colors.textMuted} style={{ fontSize: 10, lineHeight: 12 }}>{r.sub}</T> : null}
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal ref={ref} style={{ flex: 1 }} onContentSizeChange={() => today && ref.current?.scrollTo({ x: Math.max(0, today - 5) * CELL, animated: false })}>
        <View>
          <View style={styles.tr}>
            {Array.from({ length: days }, (_, i) => {
              const wd = new Date(from + ALMATY + i * DAY).getUTCDay();
              return (
                <T key={i} type="small" style={[styles.c, styles.head, (wd === 0 || wd === 6) && styles.weekend, i + 1 === today && styles.today]}>
                  {i + 1}
                </T>
              );
            })}
          </View>
          {rows.map((r) => (
            <View key={r.key} style={styles.tr}>
              {r.cells.map((c, i) => (
                <Pressable key={i} disabled={!onCell} onPress={() => onCell?.(r.key, i)}>
                  <T type="small" style={[styles.c, c.text ? styles.on : null, c.bad && styles.bad]}>
                    {c.text}
                  </T>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <View>
        <View style={styles.tr}>
          {sums.map((x) => (
            <T key={x} type="small" style={[styles.sum, styles.head]}>{x}</T>
          ))}
        </View>
        {rows.map((r) => (
          <View key={r.key} style={styles.tr}>
            {r.sums.map((x, i) => (
              <T key={i} type="small" style={[styles.sum, { fontWeight: '800' }]}>{x}</T>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const NAME = 96;
const ROW = 38;
const line = { borderRightWidth: 1, borderBottomWidth: 1, borderColor: Colors.border, height: ROW, lineHeight: ROW - 1, textAlign: 'center' as const };
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  body: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  table: { flexDirection: 'row', borderTopWidth: 1, borderLeftWidth: 1, borderColor: Colors.border, borderRadius: Radius.sm, backgroundColor: Colors.surface, overflow: 'hidden' },
  tr: { flexDirection: 'row' },
  name: { borderRightWidth: 1, borderBottomWidth: 1, borderColor: Colors.border, height: ROW, width: NAME, paddingHorizontal: 6, justifyContent: 'center' },
  c: { ...line, width: CELL },
  sum: { ...line, width: 48 },
  head: { fontWeight: '800', backgroundColor: 'rgba(217,100,58,0.12)' },
  weekend: { color: StaffAccent },
  today: { backgroundColor: 'rgba(217,100,58,0.3)' },
  on: { fontWeight: '700' },
  bad: { color: Colors.danger, backgroundColor: 'rgba(220,38,38,0.08)' },
  form: { gap: Spacing.two, padding: Spacing.three, borderRadius: Radius.md, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
});
