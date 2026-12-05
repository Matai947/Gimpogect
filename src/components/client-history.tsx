import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Chip, ChipRow, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { clubById, formatPrice, planById } from '@/data/mock';
import { fetchMemberHistory, type MemberHistory } from '@/lib/api';
import { useApp, useI18n } from '@/store/app-context';

type Kind = 'buy' | 'visit' | 'card';
type Item = { ts: number; kind: Kind; icon: React.ComponentProps<typeof Ionicons>['name']; text: string; sub?: string; color?: string };

const ALMATY = 5 * 3600000;
const dmy = (ts: number) => new Date(ts + ALMATY).toISOString().slice(0, 10).split('-').reverse().join('.');
const hm = (ts: number) => new Date(ts + ALMATY).toISOString().slice(11, 16);
const dateOf = (iso?: string) => (iso ? iso.split('-').reverse().join('.') : '');
const club = (id: string) => clubById(id)?.name.replace('Seven Gym ', '') ?? id;
const plan = (id?: string) => (id ? (planById(id)?.name ?? id) : '');
const PAY: Record<string, string> = { cash: 'наличные', kaspi: 'Kaspi', card: 'карта', transfer: 'перевод', split: 'частями', desk: 'касса' };

/** The client's whole history on the card, newest first: visits, purchases and refunds, and everything done to the card
 *  (freezes, a dropped password, a corrected pass, a new name, another hall). Filtered by kind, shown by date. */
export function ClientHistory({ id, accent }: { id: string; accent: string }) {
  const { t, td } = useI18n();
  const { staffCode } = useApp();
  const [open, setOpen] = useState(false);
  const [h, setH] = useState<MemberHistory | null>(null);
  const [filter, setFilter] = useState<Kind | 'all'>('all');
  const [shown, setShown] = useState(30);

  useEffect(() => {
    if (!open || h || !staffCode) return;
    let live = true;
    fetchMemberHistory(staffCode, id).then((r) => live && r && setH(r));
    return () => {
      live = false;
    };
  }, [open, h, staffCode, id]);

  const items = useMemo(() => {
    if (!h) return [];
    const out: Item[] = [];
    for (const v of h.visits)
      out.push({ ts: v.ts, kind: 'visit', icon: v.kind === 'out' ? 'exit-outline' : 'enter-outline', text: v.kind === 'out' ? t('ch_out') : v.kind === 'onefit' ? t('ch_in_onefit') : t('ch_in'), sub: club(v.club), color: v.kind === 'out' ? Colors.textMuted : undefined });
    for (const s of h.sales) {
      const refund = s.kind === 'refund';
      const left = s.amount - (s.refunded ?? 0);
      out.push({
        ts: s.ts,
        kind: 'buy',
        icon: refund ? 'arrow-undo-outline' : s.kind === 'plan' ? 'card-outline' : 'cart-outline',
        text: `${refund ? t('ch_refund') + ': ' : ''}${td(s.title)} — ${formatPrice(refund ? s.amount : left)}`,
        sub: [PAY[s.method] ?? s.method, s.disc ? `−${s.disc}%` : '', s.refunded && !refund ? t('ch_refunded', { sum: formatPrice(s.refunded) }) : '', club(s.clubId), s.staff].filter(Boolean).join(' • '),
        color: refund ? Colors.danger : undefined,
      });
    }
    const who = (by: string) => (by === 'client' ? t('ch_by_client') : by === 'owner' ? t('role_owner') : by);
    for (const e of h.log) {
      const text =
        e.t === 'freeze' ? t('ch_freeze', { n: e.days ?? 0, date: dateOf(e.until) })
        : e.t === 'unfreeze' ? t('ch_unfreeze', { n: e.back ?? 0 })
        : e.t === 'reset' ? t('ch_reset')
        : e.t === 'rename' ? t('ch_rename', { from: e.from ?? '', to: e.to ?? '' })
        : t('ch_edit', { plan: td(plan(e.plan)), date: dateOf(e.end) }) + (e.visits !== undefined ? ` • ${t('visits_left_n', { n: e.visits })}` : '');
      out.push({ ts: e.ts, kind: 'card', icon: e.t === 'freeze' || e.t === 'unfreeze' ? 'snow-outline' : e.t === 'reset' ? 'key-outline' : 'create-outline', text, sub: who(e.by), color: e.t === 'freeze' ? Colors.info : undefined });
    }
    for (const f of h.fixes) out.push({ ts: f.ts, kind: 'card', icon: 'swap-horizontal-outline', text: t('ch_fix', { from: td(plan(f.from)), to: td(plan(f.to)) }), sub: `${f.reason} • ${who(f.by)}` });
    for (const m of h.moves) out.push({ ts: m.ts, kind: 'card', icon: 'business-outline', text: t('ch_move', { from: club(m.from), to: club(m.to) }), sub: who(m.staff) });
    return out.sort((a, b) => b.ts - a.ts);
  }, [h, t, td]);

  const list = items.filter((x) => filter === 'all' || x.kind === filter);
  const count = (k: Kind) => items.filter((x) => x.kind === k).length;

  return (
    <View style={styles.box}>
      <Pressable onPress={() => setOpen(!open)} style={styles.head}>
        <Ionicons name="time-outline" size={16} color={accent} />
        <T type="small" color={accent} style={{ fontWeight: '700', flex: 1 }}>
          {t('ch_title')}
          {h ? ` • ${items.length}` : ''}
        </T>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={accent} />
      </Pressable>
      {!open ? null : !h ? (
        <T type="small" color={Colors.textMuted}>…</T>
      ) : (
        <>
          <ChipRow>
            <Chip label={`${t('ch_all')} ${items.length}`} active={filter === 'all'} onPress={() => setFilter('all')} />
            <Chip label={`${t('ch_buys')} ${count('buy')}`} active={filter === 'buy'} onPress={() => setFilter('buy')} />
            <Chip label={`${t('ch_visits')} ${count('visit')}`} active={filter === 'visit'} onPress={() => setFilter('visit')} />
            <Chip label={`${t('ch_card')} ${count('card')}`} active={filter === 'card'} onPress={() => setFilter('card')} />
          </ChipRow>
          {list.length === 0 ? <T type="small" color={Colors.textMuted}>{t('ch_none')}</T> : null}
          {list.slice(0, shown).map((x, i) => {
            const day = dmy(x.ts);
            const newDay = i === 0 || dmy(list[i - 1].ts) !== day;
            return (
              <View key={`${x.ts}${i}`}>
                {newDay ? <T type="label" color={Colors.textSecondary} style={styles.day}>{day}</T> : null}
                <View style={styles.row}>
                  <T type="small" color={Colors.textMuted} style={styles.time}>{hm(x.ts)}</T>
                  <Ionicons name={x.icon} size={16} color={x.color ?? Colors.textSecondary} style={{ marginTop: 1 }} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T type="small" color={x.color} style={{ fontWeight: '600' }}>{x.text}</T>
                    {x.sub ? <T type="small" color={Colors.textMuted}>{x.sub}</T> : null}
                  </View>
                </View>
              </View>
            );
          })}
          {list.length > shown ? <Button title={t('ch_more', { n: list.length - shown })} size="sm" variant="secondary" onPress={() => setShown(shown + 30)} /> : null}
          <T type="small" color={Colors.textMuted}>{t('ch_hint')}</T>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: Spacing.two, padding: Spacing.two, borderRadius: Radius.md, backgroundColor: Colors.surfaceAlt },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  day: { marginTop: Spacing.two, marginBottom: 2 },
  row: { flexDirection: 'row', gap: 8, paddingVertical: 4 },
  time: { width: 40 },
});
