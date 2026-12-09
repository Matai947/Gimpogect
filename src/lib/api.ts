import type { Content, ContentSection } from '@/data/content';
import type { ClassTemplate, ClubConfig } from '@/data/mock';
import type { Sale } from '@/data/owner';

// Client registry API (functions/api/clients.js on Cloudflare Pages). Every call is best effort:
// the app keeps working offline and just stops syncing.
// The web build talks to the server it was loaded from; native builds use the public address.
const BASE = process.env.EXPO_PUBLIC_API_URL ?? (typeof location !== 'undefined' && location.protocol === 'https:' ? location.origin : 'https://7gym.kz');

export type RemoteMembership = { planId: string; startDate: string; endDate: string; freezeDaysLeft: number; freezesLeft?: number; freezeMax?: number; frozenUntil?: string; visitsLeft?: number; dayOnly?: boolean };
export type RemoteProfile = { age?: number; goal?: string; heightCm?: number; weightKg?: number; targetWeightKg?: number; gender?: string; level?: string; daysPerWeek?: number };
export type RemoteSession = { clubId: string; inTs: number; outTs?: number };
export type OneFitVisit = { d: string; c: string; ts: number };
export type RemoteClient = { id: string; freeEntry?: { by: string; at: number }; photoAt?: number; onefit?: OneFitVisit[]; name: string; phone: string; homeClubId: string; since: string; note?: string; trialUsed?: boolean; pending?: { planId: string; days: number; freezeDays?: number; visitsLeft?: number; dayOnly?: boolean }; membership?: RemoteMembership; profile?: RemoteProfile; session?: RemoteSession };
export type RemoteMe = { freeEntry?: boolean; membership: RemoteMembership | null; name: string | null; homeClubId: string | null; profile: RemoteProfile | null };
export type Lead = { name: string; phone: string; clubId: string; lang: string; ts: number };

type Init = { method?: 'POST'; body?: unknown; code?: string; token?: string; trainerToken?: string; query?: string };

/** The server's clock against this device's: phones and PCs in Kazakhstan are often an hour off (UTC+6 vs UTC+5), so durations use the server's time. */
let skew = 0;
export const serverNow = () => Date.now() + skew;

/** Called when the server refuses the client's sign-in token: the app then signs the client out and asks to sign in again. */
let tokenRefused: (() => void) | null = null;
export const onTokenRefused = (f: (() => void) | null) => {
  tokenRefused = f;
};

/** Called when the server no longer takes the staff sign-in (it lasts 30 days, and a new code ends it): the desk is
 *  signed out and asked for the code again, instead of showing empty lists. */
let staffRefused: (() => void) | null = null;
export const onStaffRefused = (f: (() => void) | null) => {
  staffRefused = f;
};
let staffChecking = false;

async function raw(op: string, init?: Init): Promise<{ status: number; data: unknown }> {
  try {
    const res = await fetch(`${BASE}/api/clients?op=${op}${init?.query ?? ''}`, {
      method: init?.method ?? 'GET',
      headers: { 'content-type': 'application/json', ...(init?.code ? { 'x-code': init.code } : {}), ...(init?.token ? { 'x-token': init.token } : {}), ...(init?.trainerToken ? { 'x-trainer': init.trainerToken } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const at = Date.parse(res.headers.get('date') ?? '');
    if (at) skew = at - Date.now();
    if (res.status === 401 && init?.token) tokenRefused?.();
    // a staff request refused: ask the server who this is; only a refused sign-in (not a refused op) signs the desk out
    if (res.status === 401 && init?.code && op !== 'whoami' && !staffChecking) {
      staffChecking = true;
      void raw('whoami', { code: init.code }).then((w) => {
        staffChecking = false;
        if (w.status === 401) staffRefused?.();
      });
    }
    return { status: res.status, data: await res.json().catch(() => null) };
  } catch {
    return { status: 0, data: null };
  }
}

async function call<T>(op: string, init?: Init): Promise<T | null> {
  const r = await raw(op, init);
  return r.status >= 200 && r.status < 300 ? (r.data as T) : null;
}

/** Create an account (with a password) or update your own (with the token). */
export const registerClient = (c: { id: string; name: string; phone: string; homeClubId: string; profile?: RemoteProfile; password?: string }, token?: string) =>
  call<{ membership: RemoteMembership | null; token?: string }>('register', { method: 'POST', body: c, token });

/** Phone + password. status 404 = unknown phone, 401 = wrong password, 0 = offline. */
export const loginClient = async (id: string, password: string) => {
  const r = await raw('login', { method: 'POST', body: { id, password } });
  return { status: r.status, data: r.status === 200 ? (r.data as { token: string; account: RemoteMe }) : null };
};

/** Freeze for `days` (or unfreeze when days is 0): the client with their token, or the desk with its code. */
export const freezeRemote = async (id: string, days: number, auth: { token?: string; code?: string }) => {
  const r = await raw(days > 0 ? 'freeze' : 'unfreeze', { method: 'POST', token: auth.token, code: auth.code, body: { id, days } });
  return r.status === 200 ? (r.data as { membership: RemoteMembership }).membership : null;
};
export const fetchMyMembership = (id: string, token: string) => call<RemoteMe>('me', { query: `&id=${id}`, token });
/** The days a client came: `token` for the client's own app, `code` for the desk. */
export type MemberVisit = { d: string; c: string; ts: number; onefit: boolean };
/** The card's whole history for the desk. `log`: what was done to the card (freeze, unfreeze, reset, edit, rename). */
export type CardEvent = { ts: number; t: 'freeze' | 'unfreeze' | 'reset' | 'edit' | 'rename'; by: string; days?: number; until?: string; back?: number; plan?: string; end?: string; visits?: number; from?: string; to?: string };
export type MemberHistory = {
  visits: { ts: number; club: string; kind: string }[];
  sales: { id: string; ts: number; kind: string; title: string; amount: number; method: string; clubId: string; staff: string; refunded?: number; disc?: number }[];
  log: CardEvent[];
  fixes: { ts: number; by: string; from: string; to: string; toEnd?: string; reason: string }[];
  moves: { ts: number; from: string; to: string; staff: string }[];
};
export const fetchMemberHistory = (code: string, id: string) => call<MemberHistory>('member-history', { code, query: `&id=${encodeURIComponent(id)}` });
export const fetchMemberVisits = async (id: string, auth: { token?: string; code?: string }) => (await call<{ visits: MemberVisit[] }>('member-visits', { query: `&id=${id}`, token: auth.token, code: auth.code }))?.visits ?? null;

/** A fresh single-use proof for the client's own QR (valid 90 seconds). */
export const fetchQrProof = async (id: string, token: string) => (await call<{ code: string }>('qr', { token, query: `&id=${id}` }))?.code ?? null;

/** Staff mode: the owner's code or an administrator's personal code. 401 = wrong, 429 = locked for 15 minutes, 0 = offline. */
export const staffLoginRemote = async (code: string) => {
  const r = await raw('staff-login', { method: 'POST', body: { code } });
  return { status: r.status, data: r.status === 200 ? (r.data as { role: 'owner' } | { role: 'admin' | 'manager' | 'accountant'; token: string; name: string; id: string }) : null };
};
export type StaffRole = 'admin' | 'manager' | 'accountant';
export type AdminRec = { id: string; name: string; role?: StaffRole; at: number; since: number; codeBy?: string };
export const fetchAdmins = async (code: string) => (await call<{ admins: AdminRec[] }>('admins', { code }))?.admins ?? null;
export const saveAdmin = async (code: string, b: { id?: string; name: string; code: string; role: StaffRole }) => ({ status: (await raw('admin-save', { method: 'POST', code, body: b })).status });
export const deleteAdmin = (code: string, id: string) => call<{ ok: true }>('admin-del', { method: 'POST', code, body: { id } });

export const fetchLeads = async (code: string) => (await call<{ leads: Lead[] }>('leads', { code }))?.leads ?? null;

export const fetchClients = async (code: string) => (await call<{ clients: RemoteClient[] }>('list', { code }))?.clients ?? null;

/** The client's photo (taken at the desk): a small JPEG as a data URL, or null. */
/** undefined = not reached (try again), null = no photo. */
export const fetchPhoto = async (code: string, id: string) => {
  const r = await call<{ photo: string | null }>('photo', { code, query: `&id=${encodeURIComponent(id)}` });
  return r ? r.photo : undefined;
};
export const setPhotoRemote = (code: string, id: string, photo: string) => call<{ ok: true }>('photo-set', { method: 'POST', code, body: { id, photo } });
/** The manager adds a client without the app (an old phone): name and phone. */
export const clientAddRemote = (code: string, b: { name: string; phone: string; clubId: string }) => call<{ ok: true; id: string; name: string; existed?: boolean }>('client-add', { method: 'POST', code, body: b });
/** Front desk: a 1Fit member walks in. Creates the card if needed and records one 1Fit visit for the day. */
export const onefitRemote = (code: string, b: { name: string; phone: string; clubId: string }) => call<{ ok: true; id: string; name: string; duplicate?: boolean }>('onefit', { method: 'POST', code, body: b });

/** Register payments, kept on the server so every device and the owner see the same books. */
export const postSale = (code: string, s: Sale) => call<{ ok: true }>('sale', { method: 'POST', code, body: s });
export const fetchSales = async (code: string, days = 120) => (await call<{ sales: Sale[] }>('sales', { code, query: `&days=${days}` }))?.sales ?? null;

export type VisitRow = { ts: number; club: string; member: string; kind: string };
export const fetchVisits = async (code: string, days = 60) => (await call<{ visits: VisitRow[] }>('visits', { code, query: `&days=${days}` }))?.visits ?? null;

/** Owner only: return money for a sale (the whole rest, or a part). */
export const refundRemote = (code: string, saleId: string, reason: string, amount?: number) => call<{ ok: true }>('refund', { method: 'POST', code, body: { saleId, amount, reason } });

/** Front desk: the client pays (part of) a debt. */
export const settleRemote = (code: string, debtId: string, amount: number, method: string, staff: string) => call<{ ok: true }>('settle', { method: 'POST', code, body: { debtId, amount, method, staff } });

export type TrainerLoad = { id: string; trainerId: string; clubId: string; date: string; sessions: number; note?: string; staff?: string };
/** Administrators record how many sessions a trainer worked (the schedule itself is not in the system). */
export const postLoad = (code: string, b: { trainerId: string; clubId: string; date: string; sessions: number; note: string; staff: string }) => call<{ ok: true; id: string }>('load', { method: 'POST', code, body: b });
export const fetchLoads = async (code: string, days = 60) => (await call<{ loads: TrainerLoad[] }>('loads', { code, query: `&days=${days}` }))?.loads ?? null;
export const deleteLoad = (code: string, id: string) => call<{ ok: true }>('load-del', { method: 'POST', code, body: { id } });

/** Administrators' shifts: "I have arrived" starts one, "I finish my shift" closes it. auto = the person forgot to close it. */
export type Shift = { id: string; staff: string; clubId: string; start: number; end: number | null; auto?: boolean };
export const startShift = (code: string, b: { staff: string; clubId: string }) => call<{ ok: true; id: string; start: number }>('shift-start', { method: 'POST', code, body: b });
export const endShift = (code: string, id: string) => call<{ ok: true; end: number }>('shift-end', { method: 'POST', code, body: { id } });
export const fetchWhoami = async (code: string) => (await call<{ name: string }>('whoami', { code }))?.name ?? null;
export const fetchShifts = async (code: string, days = 30) => (await call<{ shifts: Shift[] }>('shifts', { code, query: `&days=${days}` }))?.shifts ?? null;

export type Withdrawal = { ts: number; amount: number; reason: string; note: string; staff: string; responsible: string; confirmed: boolean; confirmedBy?: string; clubId?: string; move?: string; toClubId?: string };
/** Cash taken from one club's drawer to another's: pending until the receiving desk accepts it. */
export type CashMove = { id: string; ts: number; from: string; to: string; amount: number; responsible: string; note: string; staff: string; status: 'pending' | 'accepted'; acceptedBy?: string; acceptedAt?: number };
/** The cash drawer of a club: opened with a count, money taken out, closed with a count. */
export type CashDrawer = { id: string; clubId: string; staff: string; open: number; openCash: number; outs: Withdrawal[]; ins?: { ts: number; amount: number; note: string; staff: string; move?: string; fromClubId?: string }[]; added?: number; close: number | null; counted?: number; expected: number; cashIn: number; refunds: number; taken?: number };
export const fetchCash = async (code: string, clubId: string) => (await call<{ drawer: CashDrawer | null }>('cash', { code, query: `&clubId=${clubId}` }))?.drawer;
/** The open drawer and, when none is open, the last closed one (its shift report). */
export const fetchCashState = async (code: string, clubId: string) => await call<{ drawer: CashDrawer | null; last: (CashDrawer & { closedBy?: string }) | null }>('cash', { code, query: `&clubId=${clubId}` });
export const cashOpen = async (code: string, b: { clubId: string; staff: string; amount?: number }) => (await call<{ drawer: CashDrawer }>('cash-open', { method: 'POST', code, body: b }))?.drawer ?? null;
/** null = refused (no connection, more than in the drawer) and `wrongCode` when the owner's code did not match. */
export const cashOut = async (code: string, b: { id: string; amount: number; reason: string; note: string; staff: string; responsible: string; ownerCode: string }) => {
  const r = await raw('cash-out', { method: 'POST', code, body: b });
  return { drawer: r.status === 200 ? (r.data as { drawer: CashDrawer }).drawer : null, wrongCode: r.status === 403 };
};
export const cashIn = async (code: string, b: { id: string; amount: number; note: string; staff: string }) => (await call<{ drawer: CashDrawer }>('cash-in', { method: 'POST', code, body: b }))?.drawer ?? null;
export const fetchWithdrawals = async (code: string, days = 30) => (await call<{ withdrawals: Withdrawal[] }>('withdrawals', { code, query: `&days=${days}` }))?.withdrawals ?? null;
export const cashClose = async (code: string, b: { id: string; counted: number; staff: string }) => (await call<{ drawer: CashDrawer }>('cash-close', { method: 'POST', code, body: b }))?.drawer ?? null;
export const cashMove = async (code: string, b: { id: string; to: string; amount: number; responsible: string; note: string; staff: string }) => (await call<{ drawer: CashDrawer }>('cash-move', { method: 'POST', code, body: b }))?.drawer ?? null;
export const cashAccept = async (code: string, b: { id: string; move: string; staff: string }) => (await call<{ drawer: CashDrawer }>('cash-accept', { method: 'POST', code, body: b }))?.drawer ?? null;
export const fetchCashMoves = async (code: string, days = 30) => (await call<{ moves: CashMove[] }>('cash-moves', { code, query: `&days=${days}` }))?.moves ?? null;
export const stockSet = (code: string, b: { clubId: string; id: string; n: number | null }) => call<{ ok: true }>('stock-set', { method: 'POST', code, body: b });
/** The month-end count: what the books said (was, null = not counted before) and what was on the shelf (n). */
export type Revision = { ts: number; clubId: string; staff: string; kind?: 'start' | 'end'; lines: { id: string; name: string; price: number; was: number | null; n: number }[] };
export const stockRevision = (code: string, b: { clubId: string; staff: string; kind?: 'start' | 'end'; counts: { id: string; n: number; name: string; price: number }[] }) => call<{ ok: true; revision: Revision }>('stock-revision', { method: 'POST', code, body: b });
export const fetchRevisions = async (code: string) => (await call<{ revisions: Revision[] }>('revisions', { code }))?.revisions ?? null;
/** 'short' = the sending club has fewer than that on its shelf. */
export const stockMove = async (code: string, b: { id: string; qty: number; from: string; to: string; staff: string }) => {
  const r = await raw('stock-move', { method: 'POST', code, body: b });
  return r.status === 200 ? 'ok' : r.status === 400 ? 'short' : 'fail';
};
export const clientRephone = async (code: string, id: string, phone: string) => {
  const r = await raw('client-rephone', { method: 'POST', code, body: { id, phone } });
  return { status: r.status, data: r.status === 200 ? (r.data as { id: string; phone: string }) : null };
};
export const freeEntryRemote = async (code: string, id: string, on: boolean) => !!(await call<{ ok: true }>('free-entry', { method: 'POST', code, body: { id, on } }));
export const clientRename = (code: string, id: string, name: string) => call<{ ok: true }>('client-rename', { method: 'POST', code, body: { id, name } });
export const clientDelete = (code: string, id: string) => call<{ ok: true }>('client-del', { method: 'POST', code, body: { id } });
export const clientMove = (code: string, id: string, clubId: string) => call<{ ok: true }>('client-move', { method: 'POST', code, body: { id, clubId } });
/** A hand-made entry in the owner's safe: taken out (to the owner, collection, expenses) or put in (opening balance, top-up). */
export type SafeEntry = { id: string; ts: number; clubId: string; kind: 'in' | 'out'; amount: number; note: string; staff: string };
export const fetchSafe = async (code: string) => (await call<{ entries: SafeEntry[] }>('safe', { code }))?.entries ?? null;
export const safeOp = (code: string, b: { clubId: string; kind: 'in' | 'out'; amount: number; note: string }) => call<{ ok: true }>('safe-op', { method: 'POST', code, body: b });
/** A must-pay of a club, every month by a day (rent, utilities, salaries). */
export type ExpenseTpl = { id: string; clubId: string; title: string; amount: number; day: number; by: string; at?: number; once?: boolean };
/** An expense paid: of a must-pay for a month (tplId) or a one-off. */
export type Expense = { id: string; ts: number; clubId: string; month: string; day?: string; tplId?: string; title: string; amount: number; method: 'cash' | 'noncash'; note: string; staff: string };
export const fetchExpenses = async (code: string) => (await call<{ templates: ExpenseTpl[]; payments: Expense[] }>('expenses', { code })) ?? null;
export const saveExpenseTpl = (code: string, b: { id?: string; clubId: string; title: string; amount: number; day: number; once?: boolean }) => call<{ ok: true; id: string }>('exp-tpl-save', { method: 'POST', code, body: b });
export const deleteExpenseTpl = (code: string, id: string) => call<{ ok: true }>('exp-tpl-del', { method: 'POST', code, body: { id } });
/** What 1Fit paid a club for a month (from 1Fit's statement). */
export type OneFitPay = { clubId: string; month: string; amount: number; by: string; ts: number };
export const fetchOneFitPays = async (code: string) => (await call<{ pays: OneFitPay[] }>('onefit-pays', { code }))?.pays ?? null;
export const saveOneFitPay = (code: string, b: { clubId: string; month: string; amount: number }) => call<{ ok: true }>('onefit-pay', { method: 'POST', code, body: b });
/** Staff outside the till on a 2/2 roster: works two days from `start`, rests two; `flip` days are swapped by hand. */
export type RosterPerson = { id: string; clubId: string; name: string; job: string; start: string; flip: string[] };
export const fetchRoster = async (code: string) => (await call<{ people: RosterPerson[] }>('roster', { code }))?.people ?? null;
export const saveRoster = (code: string, b: Omit<RosterPerson, 'id'> & { id?: string }) => call<{ ok: true; id: string }>('roster-save', { method: 'POST', code, body: b });
export const deleteRoster = (code: string, id: string) => call<{ ok: true }>('roster-del', { method: 'POST', code, body: { id } });
export const payExpense = (code: string, b: { clubId: string; month: string; tplId?: string; title: string; amount: number; method: 'cash' | 'noncash'; note: string }) => call<{ ok: true; id: string }>('exp-pay', { method: 'POST', code, body: b });
/** Moves a payment to another month (dated that month's last day). */
export const moveExpense = (code: string, id: string, month: string) => call<{ ok: true }>('exp-move', { method: 'POST', code, body: { id, month } });
export const deleteExpense = (code: string, id: string) => call<{ ok: true }>('exp-del', { method: 'POST', code, body: { id } });
/** Push messages: the key to subscribe with, a phone's subscription, the club's news, and the manager's sending. */
export const pushKeyRemote = async () => (await call<{ key: string }>('push-key', {}))?.key ?? null;
export const pushSubRemote = (sub: unknown, who: { memberId?: string; token?: string; clubId?: string }) => call<{ ok: true }>('push-sub', { method: 'POST', token: who.token, body: { sub, memberId: who.memberId, clubId: who.clubId } });
export type NewsItem = { ts: number; title: string; body: string; url: string; clubId: string };
export const fetchNews = async () => (await call<{ news: NewsItem[] }>('news', {}))?.news ?? null;
export type PushLog = { id: string; ts: number; title: string; body: string; url: string; audience: string; clubId: string; sent: number; failed: number; by: string };
export const fetchPushLog = async (code: string) => (await call<{ log: PushLog[]; subscribers: number }>('push-log', { code })) ?? null;
export const pushSendRemote = (code: string, b: { title: string; body: string; url: string; audience: string; clubId: string; image?: string }) => call<{ ok: true; sent: number; failed: number; total: number }>('push-send', { method: 'POST', code, body: b });
/** People inside each club right now (counts only, public). */
export const fetchOccupancy = async () => (await call<{ inside: Record<string, number> }>('occupancy', {}))?.inside ?? null;
export const fetchCashes = async (code: string, days = 30) => (await call<{ cashes: CashDrawer[] }>('cashes', { code, query: `&days=${days}` }))?.cashes ?? null;

/** Editable content (prices, plans, trainers, rules, schedule, promotions, photos), as the administrators set it. */
export const fetchContent = async (code?: string) => (await call<{ content: Content }>('content', { code: code || undefined }))?.content ?? null;
export const saveContentRemote = (code: string, section: ContentSection, data: unknown, by: string) => call<{ ok: true }>('content-save', { method: 'POST', code, body: { section, data, by } });
/** Uploads a photo (base64) to the public media bucket and returns its address. */
export const uploadPhoto = async (code: string, ext: string, base64: string) => (await call<{ url: string }>('upload', { method: 'POST', code, body: { ext, data: base64 } }))?.url ?? null;

/** The network's clubs, as the owner set them (empty until the owner saves a list). */
export const fetchClubs = async () => (await call<{ clubs: ClubConfig[] }>('clubs'))?.clubs ?? null;
/** Owner only: adds or edits branches. */
export const saveClubs = (code: string, clubs: ClubConfig[]) => call<{ ok: true }>('clubs-save', { method: 'POST', code, body: { clubs } });

/** A trainer signs in with the PIN the administrators gave them. */
export async function trainerLoginRemote(trainerId: string, pin: string): Promise<{ status: 'ok'; token: string } | { status: 'wrong' | 'locked' | 'nopin' | 'offline' }> {
  const r = await raw('trainer-login', { method: 'POST', body: { trainerId, pin } });
  if (r.status === 200 && (r.data as { token?: string })?.token) return { status: 'ok', token: (r.data as { token: string }).token };
  return { status: r.status === 401 ? 'wrong' : r.status === 429 ? 'locked' : r.status === 404 ? 'nopin' : 'offline' };
}

export type Appointment = { id: string; trainerId: string; clubId: string; clientId: string; clientName: string; clientPhone: string; kind: 'weekly' | 'once'; weekdays: number[]; date: string; time: string; durationMin: number; note: string; active: boolean };
export type TrainerMe = { classes: ClassTemplate[]; appointments: Appointment[]; sessions: TrainerLoad[]; clients: { name: string; ts: number; club: string }[] };

/** Front desk: give a trainer a client and a time. The trainer sees it in their cabinet. */
export const saveAppt = (code: string, a: Omit<Appointment, 'id' | 'active'> & { id?: string }) => call<{ ok: true; id: string }>('appt-save', { method: 'POST', code, body: a });
export const fetchAppts = async (code: string) => (await call<{ appts: Appointment[] }>('appts', { code }))?.appts ?? null;
export const deleteAppt = (code: string, id: string) => call<{ ok: true }>('appt-del', { method: 'POST', code, body: { id } });
/** The signed-in trainer's own classes, recorded sessions and personal clients. null = expired or offline. */
export const fetchTrainerMe = (trainerToken: string) => call<TrainerMe>('trainer-me', { trainerToken });

/** Administrators give a trainer a PIN (4–8 digits). It cannot be read back, only replaced. */
export const setTrainerPin = (code: string, trainerId: string, pin: string) => call<{ ok: true }>('trainer-pin', { method: 'POST', code, body: { trainerId, pin } });
/** Switch a trainer's sign-in off: the PIN is deleted and the trainer's open sessions end. */
export const clearTrainerPin = (code: string, trainerId: string) => call<{ ok: true }>('trainer-pin-clear', { method: 'POST', code, body: { trainerId } });
export const fetchTrainerPins = async (code: string) => (await call<{ set: string[] }>('trainer-pins', { code }))?.set ?? null;

/** The manager corrects a running pass: dates, visits left, freezes. */
export const editMembershipRemote = (code: string, c: { id: string; name: string; phone: string; membership: RemoteMembership }) => call<{ ok: true }>('membership-edit', { method: 'POST', code, body: c });
export const grantRemote = (code: string, c: { id: string; name: string; phone: string; membership: RemoteMembership }) => call<{ ok: true }>('grant', { method: 'POST', code, body: c });
/** The same grant with its own id (a retry never prolongs twice) and the answer's status: 0 = no connection, 4xx = refused. */
export const grantRemoteOnce = async (code: string, c: { id: string; name: string; phone: string; membership: RemoteMembership; gid: string }) => {
  const r = await raw('grant', { method: 'POST', code, body: c });
  return { status: r.status, error: (r.data as { error?: string } | null)?.error };
};
/** Manager or owner swaps a plan added by mistake; the server keeps who, when and why. */
export const planFixRemote = (code: string, id: string, membership: RemoteMembership, reason: string) => call<{ ok: true }>('plan-fix', { method: 'POST', code, body: { id, membership, reason } });

/** Records an entry. With the client's QR proof the server checks it first (automatic entry); without it the desk admits by hand. */
export const checkinRemote = (code: string, id: string, clubId: string, qr?: string) => call<{ ok: true; visitsLeft?: number; membership?: RemoteMembership | null }>('checkin', { method: 'POST', code, body: { id, clubId, ...(qr ? { qr } : {}) } });

export const checkoutRemote = (code: string, id: string) => call<{ ok: true }>('checkout', { method: 'POST', code, body: { id } });

/** Front desk: forget a client's password so they can set a new one. */
export const resetPasswordRemote = (code: string, id: string) => call<{ ok: true }>('reset-password', { method: 'POST', code, body: { id } });
