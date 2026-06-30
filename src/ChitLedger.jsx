import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard, Wallet, Bell, Sparkles, Plus, ArrowLeft, Check, X,
  ChevronRight, Trash2, Send, Loader2, Pencil, UserPlus, Minus,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, Cell,
} from 'recharts';

/* ---------------------------------------------------------------------- */
/* Ledger design tokens                                                   */
/* ---------------------------------------------------------------------- */
const C = {
  cover: '#1F1B16',
  coverSoft: '#2A241E',
  navMuted: '#B7AC95',
  paper: '#FBF6EC',
  paperLine: '#E4D9C0',
  ink: '#2A2118',
  inkSoft: '#6E6151',
  maroon: '#7C2335',
  maroonDeep: '#5C1A27',
  gold: '#B6862C',
  goldSoft: '#E8C77A',
  profit: '#2F6B4F',
  profitSoft: '#DEEFE4',
  loss: '#9B3A2E',
  lossSoft: '#F5E2DB',
  amberWarn: '#A87A1E',
  amberWarnSoft: '#F3E6C8',
  white: '#FFFFFF',
};
const SERIF = "'Fraunces', Georgia, serif";
const MONO = "'IBM Plex Mono', 'Courier New', monospace";
const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/* ---------------------------------------------------------------------- */
/* Helpers                                                                 */
/* ---------------------------------------------------------------------- */
function fmtINR(n) {
  const v = Math.round(Number(n) || 0);
  return '₹' + v.toLocaleString('en-IN');
}
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}
function addMonthsISO(iso, n) {
  const d = new Date(iso);
  d.setMonth(d.getMonth() + n);
  return d.toISOString();
}
function daysFromToday(iso) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const target = new Date(iso); target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / 86400000);
}
function genId(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function waLink(phone, text) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = '91' + digits;
  return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text);
}
async function askAI(systemPrompt, userPrompt) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 1000,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = JSON.stringify(await res.json()); } catch (e) { /* ignore */ }
    throw new Error('AI request failed (' + res.status + ') ' + detail);
  }
  const data = await res.json();
  const text = (data.content || []).map((b) => b.text || '').join('\n').trim();
  if (!text) throw new Error('AI returned an empty response.');
  return text;
}

/* ---------------------------------------------------------------------- */
/* Payment status: a member can owe a custom amount and pay it in parts.  */
/* unpaid -> nothing paid. partial -> something paid but short. paid ->   */
/* amountPaid covers amount due.                                         */
/* ---------------------------------------------------------------------- */
function paymentStatus(p) {
  const amt = Number(p.amount) || 0;
  const paidAmt = Number(p.amountPaid) || 0;
  if (paidAmt <= 0) return 'unpaid';
  if (paidAmt >= amt) return 'paid';
  return 'partial';
}
function statusMeta(status) {
  if (status === 'paid') return { label: 'Paid', color: C.profit, bg: C.profitSoft };
  if (status === 'partial') return { label: 'Partial', color: C.amberWarn, bg: C.amberWarnSoft };
  return { label: 'Unpaid', color: C.loss, bg: C.lossSoft };
}

function buildCycles(chit) {
  const installment = Math.round(chit.chitValue / chit.duration);
  const cycles = [];
  for (let i = 1; i <= chit.duration; i++) {
    cycles.push({
      id: genId('cyc'),
      monthNumber: i,
      dueDate: addMonthsISO(chit.startDate, i),
      winnerMemberId: null,
      discountBid: 0,
      payoutAmount: 0,
      payoutDate: null,
      commissionEarned: i === 1 ? Math.round((chit.chitValue * chit.commissionPercent) / 100) : 0,
      payments: chit.members.map((m) => ({ memberId: m.id, amount: installment, amountPaid: 0, paidDate: null })),
    });
  }
  return cycles;
}
// Fills in defaults for any chit saved in an older shape (e.g. boolean
// `paid` instead of `amountPaid`), so older saved chits keep working.
function normalizeChit(chit) {
  const installment = Math.round(chit.chitValue / chit.duration) || 0;
  const cycles = (chit.cycles || []).map((c) => ({
    winnerMemberId: null,
    discountBid: 0,
    payoutAmount: 0,
    payoutDate: null,
    commissionEarned: 0,
    ...c,
    payments: (c.payments || []).map((p) => {
      const amount = Number(p.amount) || installment;
      let amountPaid = Number(p.amountPaid);
      if (!Number.isFinite(amountPaid)) amountPaid = p.paid ? amount : 0;
      return { memberId: p.memberId, paidDate: p.paidDate || null, amount, amountPaid };
    }),
  }));
  return { extras: [], ...chit, cycles };
}
function getFinancials(chit) {
  const installment = chit.chitValue / chit.duration;
  const commissionTotal = chit.cycles.reduce((s, c) => s + (Number(c.commissionEarned) || 0), 0);
  const extraIncome = (chit.extras || []).filter((e) => e.type === 'income').reduce((s, e) => s + Number(e.amount), 0);
  const extraExpense = (chit.extras || []).filter((e) => e.type === 'expense').reduce((s, e) => s + Number(e.amount), 0);
  const income = commissionTotal + extraIncome;
  const net = income - extraExpense;
  let pendingCount = 0, overdueCount = 0, pendingAmount = 0, overdueAmount = 0, collectedTotal = 0, partialCount = 0;
  chit.cycles.forEach((c) => {
    const dleft = daysFromToday(c.dueDate);
    c.payments.forEach((p) => {
      const amt = Number(p.amount) || installment;
      const paidAmt = Number(p.amountPaid) || 0;
      collectedTotal += paidAmt;
      const due = amt - paidAmt;
      if (due > 0) {
        pendingCount++;
        pendingAmount += due;
        if (paidAmt > 0) partialCount++;
        if (dleft < 0) { overdueCount++; overdueAmount += due; }
      }
    });
  });
  return { installment, income, expense: extraExpense, net, pendingCount, pendingAmount, overdueCount, overdueAmount, collectedTotal, partialCount };
}
function getMemberRisk(chit, memberId) {
  let lateOrMissed = 0, total = 0;
  chit.cycles.forEach((c) => {
    const dleft = daysFromToday(c.dueDate);
    if (dleft > 0) return;
    const p = c.payments.find((pp) => pp.memberId === memberId);
    if (!p) return;
    total++;
    const status = paymentStatus(p);
    if (status !== 'paid') lateOrMissed++;
    else if (p.paidDate && new Date(p.paidDate) > new Date(c.dueDate)) lateOrMissed++;
  });
  if (total === 0) return { label: 'New', color: C.inkSoft, bg: '#EFEAE0' };
  const ratio = lateOrMissed / total;
  if (ratio === 0) return { label: 'Reliable', color: C.profit, bg: C.profitSoft };
  if (ratio < 0.34) return { label: 'Watch', color: C.amberWarn, bg: C.amberWarnSoft };
  return { label: 'High risk', color: C.loss, bg: C.lossSoft };
}
// Per-member totals and a full month-by-month history: how much they owed,
// how much they've actually paid, and whether that month is settled,
// partial, or unpaid. Also surfaces the one month they took the payout.
function getMemberStats(chit, memberId) {
  let totalPaid = 0, totalDue = 0, fullyPaidCount = 0, partialCount = 0, unpaidCount = 0;
  const history = [];
  chit.cycles.forEach((c) => {
    const p = c.payments.find((pp) => pp.memberId === memberId);
    if (!p) return;
    const amt = Number(p.amount) || 0;
    const paidAmt = Number(p.amountPaid) || 0;
    totalDue += amt;
    totalPaid += paidAmt;
    const status = paymentStatus(p);
    if (status === 'paid') fullyPaidCount++;
    else if (status === 'partial') partialCount++;
    else unpaidCount++;
    history.push({ monthNumber: c.monthNumber, dueDate: c.dueDate, amount: amt, amountPaid: paidAmt, status, paidDate: p.paidDate });
  });
  const payoutCycle = chit.cycles.find((c) => c.winnerMemberId === memberId);
  return {
    totalPaid, totalDue, fullyPaidCount, partialCount, unpaidCount, history,
    hasPayout: !!payoutCycle,
    payoutAmount: payoutCycle ? Number(payoutCycle.payoutAmount) || 0 : 0,
    payoutDate: payoutCycle ? payoutCycle.payoutDate : null,
    payoutMonth: payoutCycle ? payoutCycle.monthNumber : null,
  };
}

/* ---------------------------------------------------------------------- */
/* Small atoms                                                            */
/* ---------------------------------------------------------------------- */
function Stamp({ text, color, bg }) {
  return (
    <span
      className="inline-block px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider rounded-sm whitespace-nowrap"
      style={{ color, backgroundColor: bg, border: `1.5px solid ${color}`, transform: 'rotate(-1.5deg)', fontFamily: MONO }}
    >
      {text}
    </span>
  );
}
function StatCard({ label, value, sub, tone }) {
  const toneColor = tone === 'profit' ? C.profit : tone === 'loss' ? C.loss : tone === 'gold' ? C.gold : C.maroon;
  return (
    <div className="rounded-lg p-4 sm:p-5" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}`, borderTop: `3px solid ${toneColor}` }}>
      <div className="text-[11px] uppercase tracking-wider" style={{ color: C.inkSoft, fontFamily: MONO }}>{label}</div>
      <div className="text-2xl sm:text-3xl font-semibold mt-1" style={{ color: C.ink, fontFamily: SERIF }}>{value}</div>
      {sub && <div className="text-xs mt-1" style={{ color: C.inkSoft }}>{sub}</div>}
    </div>
  );
}
function PageHeader({ eyebrow, title, action }) {
  return (
    <div className="mb-6">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          {eyebrow && <div className="text-[11px] uppercase tracking-[0.15em] mb-1" style={{ color: C.gold, fontFamily: MONO }}>{eyebrow}</div>}
          <h1 className="text-2xl sm:text-3xl font-semibold" style={{ color: C.ink, fontFamily: SERIF }}>{title}</h1>
        </div>
        {action}
      </div>
      <div className="mt-3 space-y-[3px]">
        <div style={{ borderTop: `2px solid ${C.ink}` }} />
        <div style={{ borderTop: `1px solid ${C.paperLine}` }} />
      </div>
    </div>
  );
}
function EmptyState({ icon, title, body, action }) {
  return (
    <div className="text-center py-16 px-6 rounded-lg" style={{ border: `1.5px dashed ${C.paperLine}` }}>
      <div className="flex justify-center mb-3" style={{ color: C.inkSoft }}>{icon}</div>
      <div className="font-semibold mb-1" style={{ color: C.ink, fontFamily: SERIF, fontSize: '1.1rem' }}>{title}</div>
      <div className="text-sm mb-4" style={{ color: C.inkSoft }}>{body}</div>
      {action}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Navigation                                                             */
/* ---------------------------------------------------------------------- */
const NAV_ITEMS = [
  { id: 'dashboard', label: 'Ledger Overview', icon: LayoutDashboard },
  { id: 'chits', label: 'My Chits', icon: Wallet },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'ai', label: 'AI Assistant', icon: Sparkles },
];
function Sidebar({ view, setView, onAddChit }) {
  return (
    <>
      <div className="hidden md:flex md:flex-col md:w-60 md:shrink-0 p-5" style={{ backgroundColor: C.cover }}>
        <div className="mb-8">
          <div className="text-[11px] uppercase tracking-[0.2em]" style={{ color: C.gold, fontFamily: MONO }}>Owner's Register</div>
          <div className="text-xl font-semibold mt-1" style={{ color: '#FBF6EC', fontFamily: SERIF }}>Chit Ledger</div>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id || (item.id === 'chits' && view === 'chitDetail');
            return (
              <button
                key={item.id}
                onClick={() => setView(item.id)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors text-left"
                style={{ backgroundColor: active ? 'rgba(182,134,44,0.16)' : 'transparent', color: active ? C.goldSoft : C.navMuted }}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <button
          onClick={onAddChit}
          className="mt-6 flex items-center justify-center gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors"
          style={{ backgroundColor: C.maroon, color: '#FBF6EC' }}
        >
          <Plus size={16} /> New Chit
        </button>
        <div className="mt-auto text-[11px] pt-6" style={{ color: '#8A7E6B' }}>
          Owner's view — profit, dues &amp; reminders in one register.
        </div>
      </div>

      <div className="md:hidden fixed bottom-0 left-0 right-0 flex z-20" style={{ backgroundColor: C.cover, borderTop: `1px solid ${C.coverSoft}` }}>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id || (item.id === 'chits' && view === 'chitDetail');
          return (
            <button key={item.id} onClick={() => setView(item.id)} className="flex-1 flex flex-col items-center gap-1 py-2.5 text-[10px]" style={{ color: active ? C.goldSoft : C.navMuted }}>
              <Icon size={18} />
              {item.label.split(' ')[0]}
            </button>
          );
        })}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------------- */
/* Dashboard                                                              */
/* ---------------------------------------------------------------------- */
function Dashboard({ chits, setView, setSelectedId, onAddChit }) {
  if (chits.length === 0) {
    return (
      <div>
        <PageHeader eyebrow="Owner's Register" title="Ledger Overview" />
        <EmptyState
          icon={<Wallet size={28} />}
          title="No chits opened yet"
          body="Start your first chit fund to begin tracking profit, dues and member payments."
          action={<button onClick={onAddChit} className="px-4 py-2 rounded-md text-sm font-medium" style={{ backgroundColor: C.maroon, color: C.white }}>Open your first chit</button>}
        />
      </div>
    );
  }

  const fins = chits.map((c) => ({ chit: c, f: getFinancials(c) }));
  const totalProfit = fins.reduce((s, x) => s + x.f.net, 0);
  const totalPending = fins.reduce((s, x) => s + x.f.pendingAmount, 0);
  const totalOverdue = fins.reduce((s, x) => s + x.f.overdueAmount, 0);
  const totalMembers = chits.reduce((s, c) => s + c.members.length, 0);

  const barData = fins.map((x) => ({ name: x.chit.name.length > 12 ? x.chit.name.slice(0, 12) + '…' : x.chit.name, net: Math.round(x.f.net) }));

  const trendMap = {};
  chits.forEach((c) => {
    c.cycles.forEach((cy) => {
      if (cy.commissionEarned) {
        const d = new Date(cy.dueDate);
        const key = MONTHS_SHORT[d.getMonth()] + ' ' + String(d.getFullYear()).slice(2);
        trendMap[key] = (trendMap[key] || 0) + Number(cy.commissionEarned);
      }
    });
  });
  const trendData = Object.keys(trendMap).map((k) => ({ month: k, commission: Math.round(trendMap[k]) }));

  return (
    <div>
      <PageHeader eyebrow="Owner's Register" title="Ledger Overview" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <StatCard label="Net profit / loss" value={fmtINR(totalProfit)} tone={totalProfit >= 0 ? 'profit' : 'loss'} sub={`across ${chits.length} chit${chits.length > 1 ? 's' : ''}`} />
        <StatCard label="Pending dues" value={fmtINR(totalPending)} tone="gold" sub="not yet collected" />
        <StatCard label="Overdue amount" value={fmtINR(totalOverdue)} tone="loss" sub="past due date" />
        <StatCard label="Members" value={totalMembers} sub="across all chits" />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-lg p-4" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
          <div className="text-sm font-semibold mb-3" style={{ color: C.ink, fontFamily: SERIF }}>Net profit / loss by chit</div>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={barData}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.paperLine} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: C.inkSoft }} />
              <YAxis tick={{ fontSize: 11, fill: C.inkSoft }} />
              <Tooltip formatter={(v) => fmtINR(v)} contentStyle={{ fontFamily: MONO, fontSize: 12 }} />
              <Bar dataKey="net" radius={[3, 3, 0, 0]}>
                {barData.map((d, i) => <Cell key={i} fill={d.net >= 0 ? C.profit : C.loss} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="rounded-lg p-4" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
          <div className="text-sm font-semibold mb-3" style={{ color: C.ink, fontFamily: SERIF }}>Commission income by month</div>
          {trendData.length === 0 ? (
            <div className="text-sm py-12 text-center" style={{ color: C.inkSoft }}>No auction commission recorded yet.</div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke={C.paperLine} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: C.inkSoft }} />
                <YAxis tick={{ fontSize: 11, fill: C.inkSoft }} />
                <Tooltip formatter={(v) => fmtINR(v)} contentStyle={{ fontFamily: MONO, fontSize: 12 }} />
                <Line type="monotone" dataKey="commission" stroke={C.gold} strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="mt-6 rounded-lg" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
        <div className="px-4 pt-4 text-sm font-semibold" style={{ color: C.ink, fontFamily: SERIF }}>All chits</div>
        <div className="divide-y" style={{ borderColor: C.paperLine }}>
          {fins.map(({ chit, f }) => {
            const endISO = addMonthsISO(chit.startDate, chit.duration);
            const dleft = daysFromToday(endISO);
            const status = dleft < 0 ? 'Completed' : daysFromToday(chit.startDate) > 0 ? 'Upcoming' : 'Active';
            return (
              <button
                key={chit.id}
                onClick={() => { setSelectedId(chit.id); setView('chitDetail'); }}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02]"
              >
                <div>
                  <div className="font-medium" style={{ color: C.ink }}>{chit.name}</div>
                  <div className="text-xs mt-0.5" style={{ color: C.inkSoft }}>{chit.members.length} members · {chit.duration} months · {status}</div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-sm font-semibold" style={{ color: f.net >= 0 ? C.profit : C.loss, fontFamily: MONO }}>{fmtINR(f.net)}</div>
                    {f.overdueAmount > 0 && <div className="text-[11px]" style={{ color: C.loss }}>{fmtINR(f.overdueAmount)} overdue</div>}
                  </div>
                  <ChevronRight size={16} style={{ color: C.inkSoft }} />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Chits list                                                             */
/* ---------------------------------------------------------------------- */
function ChitsList({ chits, setView, setSelectedId, onAddChit }) {
  const newBtn = (
    <button onClick={onAddChit} className="flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium" style={{ backgroundColor: C.maroon, color: C.white }}>
      <Plus size={16} />New Chit
    </button>
  );
  if (chits.length === 0) {
    return (
      <div>
        <PageHeader eyebrow="Owner's Register" title="My Chits" action={newBtn} />
        <EmptyState icon={<Wallet size={28} />} title="No chits yet" body="Create a chit fund scheme to start tracking it." action={newBtn} />
      </div>
    );
  }
  return (
    <div>
      <PageHeader eyebrow="Owner's Register" title="My Chits" action={newBtn} />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {chits.map((chit) => {
          const f = getFinancials(chit);
          const endISO = addMonthsISO(chit.startDate, chit.duration);
          const totalDays = Math.max(1, Math.round((new Date(endISO) - new Date(chit.startDate)) / 86400000));
          const elapsedRaw = Math.round((new Date() - new Date(chit.startDate)) / 86400000);
          const elapsed = Math.min(totalDays, Math.max(0, elapsedRaw));
          const pct = Math.min(100, Math.round((elapsed / totalDays) * 100));
          const dleft = daysFromToday(endISO);
          const status = dleft < 0
            ? { t: 'Completed', c: C.inkSoft, bg: '#EFEAE0' }
            : daysFromToday(chit.startDate) > 0
              ? { t: 'Upcoming', c: C.amberWarn, bg: C.amberWarnSoft }
              : { t: 'Active', c: C.profit, bg: C.profitSoft };
          return (
            <button
              key={chit.id}
              onClick={() => { setSelectedId(chit.id); setView('chitDetail'); }}
              className="text-left rounded-lg p-4 transition-transform hover:-translate-y-0.5"
              style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}`, borderLeft: `4px solid ${C.maroon}` }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold" style={{ color: C.ink, fontFamily: SERIF, fontSize: '1.05rem' }}>{chit.name}</div>
                <Stamp text={status.t} color={status.c} bg={status.bg} />
              </div>
              <div className="text-xs mt-1" style={{ color: C.inkSoft }}>{fmtINR(chit.chitValue)} · {chit.members.length} members · {chit.duration} mo</div>
              <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: C.paperLine }}>
                <div className="h-full rounded-full" style={{ width: pct + '%', backgroundColor: C.gold }} />
              </div>
              <div className="flex justify-between mt-3 items-baseline">
                <div className="text-[11px]" style={{ color: C.inkSoft }}>{dleft < 0 ? 'Completed' : dleft + ' days left'}</div>
                <div className="text-sm font-semibold" style={{ color: f.net >= 0 ? C.profit : C.loss, fontFamily: MONO }}>{fmtINR(f.net)}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Add chit wizard                                                        */
/* ---------------------------------------------------------------------- */
function AddChit({ onCancel, onCreate }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ name: '', chitValue: '', duration: '', startDate: new Date().toISOString().slice(0, 10), commissionPercent: '5' });
  const [members, setMembers] = useState([]);
  const [memberName, setMemberName] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [error, setError] = useState('');
  const inputStyle = { backgroundColor: C.white, border: `1px solid ${C.paperLine}`, color: C.ink };

  const addMember = () => {
    if (!memberName.trim()) return;
    setMembers([...members, { id: genId('mem'), name: memberName.trim(), phone: memberPhone.trim() }]);
    setMemberName(''); setMemberPhone('');
  };
  const removeMember = (id) => setMembers(members.filter((m) => m.id !== id));
  const goStep2 = () => {
    if (!form.name.trim() || !Number(form.chitValue) || !Number(form.duration)) {
      setError('Please fill chit name, value and duration.');
      return;
    }
    setError(''); setStep(2);
  };
  const finish = () => {
    if (members.length === 0) { setError('Add at least one member.'); return; }
    const chit = {
      id: genId('chit'),
      name: form.name.trim(),
      chitValue: Number(form.chitValue),
      duration: Number(form.duration),
      commissionPercent: Number(form.commissionPercent) || 0,
      startDate: new Date(form.startDate).toISOString(),
      members,
      extras: [],
    };
    chit.cycles = buildCycles(chit);
    onCreate(chit);
  };

  return (
    <div className="max-w-2xl">
      <PageHeader
        eyebrow={`Step ${step} of 2`}
        title={step === 1 ? 'New chit — scheme details' : 'New chit — add members'}
        action={<button onClick={onCancel} className="text-sm" style={{ color: C.inkSoft }}>Cancel</button>}
      />
      {error && <div className="mb-4 text-sm px-3 py-2 rounded-md" style={{ backgroundColor: C.lossSoft, color: C.loss }}>{error}</div>}

      {step === 1 && (
        <div className="rounded-lg p-5 space-y-4" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
          <div>
            <label className="text-xs uppercase tracking-wide" style={{ color: C.inkSoft }}>Chit name</label>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Diwali Gold Chit 2026" className="w-full mt-1 px-3 py-2 rounded-md text-sm outline-none" style={inputStyle} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs uppercase tracking-wide" style={{ color: C.inkSoft }}>Chit value (₹)</label>
              <input type="number" value={form.chitValue} onChange={(e) => setForm({ ...form, chitValue: e.target.value })} placeholder="100000" className="w-full mt-1 px-3 py-2 rounded-md text-sm outline-none" style={inputStyle} />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide" style={{ color: C.inkSoft }}>Duration (months)</label>
              <input type="number" value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} placeholder="20" className="w-full mt-1 px-3 py-2 rounded-md text-sm outline-none" style={inputStyle} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs uppercase tracking-wide" style={{ color: C.inkSoft }}>Start date</label>
              <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full mt-1 px-3 py-2 rounded-md text-sm outline-none" style={inputStyle} />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide" style={{ color: C.inkSoft }}>Your commission %</label>
              <input type="number" value={form.commissionPercent} onChange={(e) => setForm({ ...form, commissionPercent: e.target.value })} placeholder="5" className="w-full mt-1 px-3 py-2 rounded-md text-sm outline-none" style={inputStyle} />
            </div>
          </div>
          <div className="text-xs" style={{ color: C.inkSoft }}>
            Default monthly installment per member:{' '}
            <span style={{ fontFamily: MONO }}>{form.chitValue && form.duration ? fmtINR(Number(form.chitValue) / Number(form.duration)) : '—'}</span>
            <span> — you can change this for any member, any month, later, and members can pay in parts.</span>
          </div>
          <button onClick={goStep2} className="px-4 py-2 rounded-md text-sm font-medium" style={{ backgroundColor: C.maroon, color: C.white }}>Next: add members →</button>
        </div>
      )}

      {step === 2 && (
        <div className="rounded-lg p-5" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
          <div className="flex flex-wrap gap-2 mb-3">
            <input value={memberName} onChange={(e) => setMemberName(e.target.value)} placeholder="Member name" className="flex-1 min-w-[120px] px-3 py-2 rounded-md text-sm outline-none" style={inputStyle} />
            <input value={memberPhone} onChange={(e) => setMemberPhone(e.target.value)} placeholder="Phone (for reminders)" className="flex-1 min-w-[120px] px-3 py-2 rounded-md text-sm outline-none" style={inputStyle} />
            <button onClick={addMember} className="px-3 py-2 rounded-md text-sm font-medium flex items-center gap-1" style={{ backgroundColor: C.gold, color: C.ink }}><Plus size={15} />Add</button>
          </div>
          {members.length === 0 ? (
            <div className="text-sm py-6 text-center" style={{ color: C.inkSoft }}>No members added yet.</div>
          ) : (
            <div className="divide-y" style={{ borderColor: C.paperLine }}>
              {members.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2 text-sm">
                  <div>
                    <span style={{ color: C.ink }}>{m.name}</span>
                    {m.phone && <span className="ml-2 text-xs" style={{ color: C.inkSoft, fontFamily: MONO }}>{m.phone}</span>}
                  </div>
                  <button onClick={() => removeMember(m.id)} style={{ color: C.loss }}><X size={15} /></button>
                </div>
              ))}
            </div>
          )}
          <div className="text-xs mt-3" style={{ color: C.inkSoft }}>{members.length} member{members.length !== 1 ? 's' : ''} added. The scheme will run for {form.duration || '—'} months.</div>
          <div className="flex gap-3 mt-5">
            <button onClick={() => setStep(1)} className="px-4 py-2 rounded-md text-sm" style={{ border: `1px solid ${C.paperLine}`, color: C.ink }}>← Back</button>
            <button onClick={finish} className="px-4 py-2 rounded-md text-sm font-medium" style={{ backgroundColor: C.maroon, color: C.white }}>Create chit</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Edit chit panel — basic details + add/remove members after creation   */
/* ---------------------------------------------------------------------- */
function EditChitPanel({ chit, onUpdate, onClose }) {
  const [name, setName] = useState(chit.name);
  const [chitValue, setChitValue] = useState(chit.chitValue);
  const [commissionPercent, setCommissionPercent] = useState(chit.commissionPercent);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const inputStyle = { backgroundColor: C.white, border: `1px solid ${C.paperLine}`, color: C.ink };

  const saveDetails = () => {
    onUpdate({ ...chit, name: name.trim() || chit.name, chitValue: Number(chitValue) || chit.chitValue, commissionPercent: Number(commissionPercent) || 0 });
  };

  const addMember = () => {
    if (!newName.trim()) return;
    const member = { id: genId('mem'), name: newName.trim(), phone: newPhone.trim() };
    const defaultAmount = Math.round(chit.chitValue / chit.duration);
    const cycles = chit.cycles.map((c) => ({
      ...c,
      payments: [...c.payments, { memberId: member.id, amount: defaultAmount, amountPaid: 0, paidDate: null }],
    }));
    onUpdate({ ...chit, members: [...chit.members, member], cycles });
    setNewName(''); setNewPhone('');
  };

  const removeMember = (memberId) => {
    if (!window.confirm('Remove this member? Their payment history in this chit will be deleted.')) return;
    const cycles = chit.cycles.map((c) => ({
      ...c,
      winnerMemberId: c.winnerMemberId === memberId ? null : c.winnerMemberId,
      payments: c.payments.filter((p) => p.memberId !== memberId),
    }));
    onUpdate({ ...chit, members: chit.members.filter((m) => m.id !== memberId), cycles });
  };

  return (
    <div className="rounded-lg p-4 mb-5" style={{ backgroundColor: C.white, border: `1.5px solid ${C.gold}` }}>
      <div className="flex items-center justify-between mb-3">
        <div className="text-sm font-semibold" style={{ color: C.ink, fontFamily: SERIF }}>Edit chit details</div>
        <button onClick={onClose} className="text-xs" style={{ color: C.inkSoft }}>Close</button>
      </div>
      <div className="grid sm:grid-cols-3 gap-3 mb-4">
        <div>
          <label className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Chit name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={inputStyle} />
        </div>
        <div>
          <label className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Chit value (₹)</label>
          <input type="number" value={chitValue} onChange={(e) => setChitValue(e.target.value)} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={inputStyle} />
        </div>
        <div>
          <label className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Your commission %</label>
          <input type="number" value={commissionPercent} onChange={(e) => setCommissionPercent(e.target.value)} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={inputStyle} />
        </div>
      </div>
      <button onClick={saveDetails} className="px-3 py-1.5 rounded-md text-xs font-medium mb-5" style={{ backgroundColor: C.maroon, color: C.white }}>Save details</button>

      <div className="text-[11px] uppercase mb-2" style={{ color: C.inkSoft }}>Members ({chit.members.length})</div>
      <div className="rounded-md overflow-hidden mb-3" style={{ border: `1px solid ${C.paperLine}` }}>
        {chit.members.map((m) => (
          <div key={m.id} className="flex items-center justify-between px-3 py-2 text-sm" style={{ borderBottom: `1px solid ${C.paperLine}` }}>
            <span style={{ color: C.ink }}>{m.name}{m.phone ? <span className="ml-2 text-xs" style={{ color: C.inkSoft, fontFamily: MONO }}>{m.phone}</span> : null}</span>
            <button onClick={() => removeMember(m.id)} className="flex items-center gap-1 text-xs" style={{ color: C.loss }}><Minus size={13} />Remove</button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New member name" className="flex-1 min-w-[120px] px-3 py-2 rounded-md text-sm" style={inputStyle} />
        <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Phone (optional)" className="flex-1 min-w-[120px] px-3 py-2 rounded-md text-sm" style={inputStyle} />
        <button onClick={addMember} className="px-3 py-2 rounded-md text-sm font-medium flex items-center gap-1" style={{ backgroundColor: C.gold, color: C.ink }}><UserPlus size={14} />Add member</button>
      </div>
      <div className="text-[11px] mt-2" style={{ color: C.inkSoft }}>New members are added to every existing month at the default installment amount — adjust per-month amounts afterward if needed.</div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Extras panel (other income / expense)                                  */
/* ---------------------------------------------------------------------- */
function ExtrasPanel({ chit, onAdd, onRemove }) {
  const [type, setType] = useState('expense');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const submit = () => {
    if (!Number(amount)) return;
    onAdd({ date: new Date().toISOString(), type, amount: Number(amount), note: note.trim() });
    setAmount(''); setNote('');
  };
  const extras = chit.extras || [];
  return (
    <div>
      <div className="rounded-lg p-4 mb-4 flex flex-wrap gap-2 items-end" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
        <select value={type} onChange={(e) => setType(e.target.value)} className="px-2 py-2 rounded-md text-sm" style={{ border: `1px solid ${C.paperLine}` }}>
          <option value="expense">Expense / loss (e.g. bad debt)</option>
          <option value="income">Extra income</option>
        </select>
        <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount ₹" className="px-3 py-2 rounded-md text-sm w-32" style={{ border: `1px solid ${C.paperLine}` }} />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="px-3 py-2 rounded-md text-sm flex-1 min-w-[140px]" style={{ border: `1px solid ${C.paperLine}` }} />
        <button onClick={submit} className="px-3 py-2 rounded-md text-sm font-medium" style={{ backgroundColor: C.maroon, color: C.white }}>Add entry</button>
      </div>
      {extras.length === 0 ? (
        <div className="text-sm text-center py-6" style={{ color: C.inkSoft }}>No extra entries. Use this to record bad debts, recovery costs, legal fees, or any other income/expense outside the monthly auction.</div>
      ) : (
        <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${C.paperLine}` }}>
          {extras.map((e, i) => (
            <div key={i} className="flex items-center justify-between px-4 py-2.5 text-sm" style={{ backgroundColor: C.white, borderBottom: `1px solid ${C.paperLine}` }}>
              <div>
                <span style={{ color: e.type === 'income' ? C.profit : C.loss, fontWeight: 600 }}>{e.type === 'income' ? '+' : '−'}{fmtINR(e.amount)}</span>
                <span className="ml-2" style={{ color: C.inkSoft }}>{e.note || (e.type === 'income' ? 'Extra income' : 'Expense')} · {fmtDate(e.date)}</span>
              </div>
              <button onClick={() => onRemove(i)} style={{ color: C.inkSoft }}><X size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ApplyToAll({ cycleId, onApply, defaultValue }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px]" style={{ color: C.inkSoft }}>Set due</span>
      <input
        type="number"
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
        className="w-20 px-2 py-1 rounded-md text-xs text-right"
        style={{ border: `1px solid ${C.paperLine}`, fontFamily: MONO }}
      />
      <button onClick={() => onApply(cycleId, value)} className="text-[11px] font-medium px-2 py-1 rounded-md" style={{ backgroundColor: C.gold, color: C.ink }}>for everyone</button>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Member drill-down: full pay history for one member in one chit         */
/* ---------------------------------------------------------------------- */
function MemberDrilldown({ chit, member, onBack }) {
  const stats = getMemberStats(chit, member.id);
  return (
    <div>
      <button onClick={onBack} className="flex items-center gap-1 text-sm mb-3" style={{ color: C.inkSoft }}><ArrowLeft size={14} />Back to members</button>
      <div className="rounded-lg p-4 mb-4" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
        <div className="font-semibold" style={{ color: C.ink, fontFamily: SERIF, fontSize: '1.1rem' }}>{member.name}</div>
        <div className="text-xs mt-0.5" style={{ color: C.inkSoft, fontFamily: MONO }}>{member.phone || 'no phone on file'}</div>
        <div className="grid grid-cols-3 gap-2 mt-3">
          <div>
            <div className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Total paid</div>
            <div className="text-sm font-semibold" style={{ color: C.profit, fontFamily: MONO }}>{fmtINR(stats.totalPaid)}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Still owed</div>
            <div className="text-sm font-semibold" style={{ color: C.loss, fontFamily: MONO }}>{fmtINR(Math.max(0, stats.totalDue - stats.totalPaid))}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Months</div>
            <div className="text-sm font-semibold" style={{ color: C.ink, fontFamily: MONO }}>{stats.fullyPaidCount} paid · {stats.partialCount} partial · {stats.unpaidCount} unpaid</div>
          </div>
        </div>
        {stats.hasPayout && (
          <div className="text-xs mt-3 px-2 py-1.5 rounded-md inline-block" style={{ backgroundColor: C.amberWarnSoft, color: C.amberWarn }}>
            Took the chit payout of {fmtINR(stats.payoutAmount)} on {fmtDate(stats.payoutDate)} (month {stats.payoutMonth})
          </div>
        )}
      </div>

      <div className="text-xs uppercase mb-2" style={{ color: C.inkSoft }}>Month-by-month</div>
      <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${C.paperLine}` }}>
        {stats.history.map((h) => {
          const meta = statusMeta(h.status);
          return (
            <div key={h.monthNumber} className="flex items-center justify-between px-4 py-2.5 text-sm" style={{ backgroundColor: C.white, borderBottom: `1px solid ${C.paperLine}` }}>
              <div className="flex items-center gap-3">
                <span className="w-14" style={{ color: C.ink, fontFamily: MONO, fontWeight: 600 }}>Mo {h.monthNumber}</span>
                <span className="text-xs" style={{ color: C.inkSoft }}>due {fmtDate(h.dueDate)}{h.paidDate ? ` · paid ${fmtDate(h.paidDate)}` : ''}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs" style={{ color: C.inkSoft, fontFamily: MONO }}>{fmtINR(h.amountPaid)} / {fmtINR(h.amount)}</span>
                <Stamp text={meta.label} color={meta.color} bg={meta.bg} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Chit detail                                                            */
/* ---------------------------------------------------------------------- */
function ChitDetail({ chit, onBack, onUpdate, onDelete }) {
  const [tab, setTab] = useState('cycles');
  const [expandedCycle, setExpandedCycle] = useState(null);
  const [editing, setEditing] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState(null);
  const f = getFinancials(chit);

  const updateCycle = (cycleId, patch) => {
    const cycles = chit.cycles.map((c) => (c.id === cycleId ? { ...c, ...patch } : c));
    onUpdate({ ...chit, cycles });
  };
  const updatePaymentAmount = (cycleId, memberId, amount) => {
    const cycles = chit.cycles.map((c) => {
      if (c.id !== cycleId) return c;
      const payments = c.payments.map((p) => (p.memberId === memberId ? { ...p, amount } : p));
      return { ...c, payments };
    });
    onUpdate({ ...chit, cycles });
  };
  const updatePaymentPaid = (cycleId, memberId, amountPaid) => {
    const cycles = chit.cycles.map((c) => {
      if (c.id !== cycleId) return c;
      const payments = c.payments.map((p) => (p.memberId === memberId ? { ...p, amountPaid, paidDate: amountPaid > 0 ? (p.paidDate || new Date().toISOString()) : null } : p));
      return { ...c, payments };
    });
    onUpdate({ ...chit, cycles });
  };
  const updatePaymentDate = (cycleId, memberId, dateStr) => {
    const cycles = chit.cycles.map((c) => {
      if (c.id !== cycleId) return c;
      const payments = c.payments.map((p) => (p.memberId === memberId ? { ...p, paidDate: dateStr ? new Date(dateStr).toISOString() : null } : p));
      return { ...c, payments };
    });
    onUpdate({ ...chit, cycles });
  };
  const markFull = (cycleId, memberId) => {
    const cycle = chit.cycles.find((c) => c.id === cycleId);
    const p = cycle.payments.find((pp) => pp.memberId === memberId);
    updatePaymentPaid(cycleId, memberId, Number(p.amount) || 0);
  };
  const applyAmountToAll = (cycleId, amount) => {
    const cycles = chit.cycles.map((c) => {
      if (c.id !== cycleId) return c;
      const payments = c.payments.map((p) => ({ ...p, amount }));
      return { ...c, payments };
    });
    onUpdate({ ...chit, cycles });
  };
  const addExtra = (extra) => onUpdate({ ...chit, extras: [...(chit.extras || []), extra] });
  const removeExtra = (idx) => onUpdate({ ...chit, extras: chit.extras.filter((_, i) => i !== idx) });

  const endISO = addMonthsISO(chit.startDate, chit.duration);
  const dleftEnd = daysFromToday(endISO);
  const selectedMember = selectedMemberId ? chit.members.find((m) => m.id === selectedMemberId) : null;

  return (
    <div>
      <button onClick={onBack} className="flex items-center gap-1 text-sm mb-4" style={{ color: C.inkSoft }}><ArrowLeft size={15} />All chits</button>
      <PageHeader
        eyebrow={`${chit.duration}-month scheme · started ${fmtDate(chit.startDate)}`}
        title={chit.name}
        action={
          <div className="flex items-center gap-3">
            <button onClick={() => setEditing((v) => !v)} className="flex items-center gap-1 text-sm" style={{ color: C.gold }}>
              <Pencil size={14} />{editing ? 'Close edit' : 'Edit chit'}
            </button>
            <button
              onClick={() => { if (window.confirm('Delete this chit and all its records?')) onDelete(chit.id); }}
              className="flex items-center gap-1 text-sm"
              style={{ color: C.loss }}
            >
              <Trash2 size={14} />Delete
            </button>
          </div>
        }
      />

      {editing && <EditChitPanel chit={chit} onUpdate={onUpdate} onClose={() => setEditing(false)} />}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <StatCard label="Chit value" value={fmtINR(chit.chitValue)} sub={`${fmtINR(f.installment)}/member/mo default`} />
        <StatCard label="Net profit/loss" value={fmtINR(f.net)} tone={f.net >= 0 ? 'profit' : 'loss'} />
        <StatCard label="Pending dues" value={fmtINR(f.pendingAmount)} tone="gold" sub={`${f.pendingCount} installment(s), ${f.partialCount} partial`} />
        <StatCard label="Time left" value={dleftEnd < 0 ? 'Done' : `${dleftEnd}d`} sub={dleftEnd < 0 ? fmtDate(endISO) : `ends ${fmtDate(endISO)}`} />
      </div>

      <div className="flex gap-1 mb-4 border-b overflow-x-auto" style={{ borderColor: C.paperLine }}>
        {[['cycles', 'Auction & Payments'], ['members', 'Members'], ['extras', 'Other income / expense']].map(([id, label]) => (
          <button key={id} onClick={() => { setTab(id); setSelectedMemberId(null); }} className="px-3 py-2 text-sm -mb-px whitespace-nowrap" style={{ borderBottom: tab === id ? `2px solid ${C.maroon}` : '2px solid transparent', color: tab === id ? C.maroon : C.inkSoft, fontWeight: tab === id ? 600 : 400 }}>{label}</button>
        ))}
      </div>

      {tab === 'cycles' && (
        <div className="space-y-2">
          {chit.cycles.map((c) => {
            const dleft = daysFromToday(c.dueDate);
            const statuses = c.payments.map(paymentStatus);
            const allPaid = statuses.every((s) => s === 'paid');
            const anyPartial = statuses.some((s) => s === 'partial');
            const isOpen = expandedCycle === c.id;
            const status = allPaid
              ? { t: 'Settled', col: C.profit, bg: C.profitSoft }
              : dleft < 0
                ? { t: anyPartial ? 'Overdue (partial)' : 'Overdue', col: C.loss, bg: C.lossSoft }
                : { t: anyPartial ? `${dleft}d left · partial` : `${dleft}d left`, col: C.amberWarn, bg: C.amberWarnSoft };
            return (
              <div key={c.id} className="rounded-lg overflow-hidden" style={{ border: `1px solid ${C.paperLine}` }}>
                <button onClick={() => setExpandedCycle(isOpen ? null : c.id)} className="w-full flex items-center justify-between px-4 py-3" style={{ backgroundColor: C.white }}>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold w-16 text-left" style={{ color: C.ink, fontFamily: MONO }}>Mo {c.monthNumber}</span>
                    <span className="text-xs" style={{ color: C.inkSoft }}>Due {fmtDate(c.dueDate)}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Stamp text={status.t} color={status.col} bg={status.bg} />
                    <ChevronRight size={16} style={{ color: C.inkSoft, transform: isOpen ? 'rotate(90deg)' : 'none' }} />
                  </div>
                </button>
                {isOpen && (
                  <div className="px-4 py-4" style={{ backgroundColor: C.paper, borderTop: `1px solid ${C.paperLine}` }}>
                    <div className="grid sm:grid-cols-3 gap-3 mb-4">
                      <div>
                        <label className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Auction winner</label>
                        <select value={c.winnerMemberId || ''} onChange={(e) => updateCycle(c.id, { winnerMemberId: e.target.value || null })} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={{ border: `1px solid ${C.paperLine}`, backgroundColor: C.white }}>
                          <option value="">— not held —</option>
                          {chit.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Discount bid (₹)</label>
                        <input type="number" value={c.discountBid} onChange={(e) => updateCycle(c.id, { discountBid: Number(e.target.value) })} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={{ border: `1px solid ${C.paperLine}`, backgroundColor: C.white }} />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Your commission (₹)</label>
                        <input type="number" value={c.commissionEarned} onChange={(e) => updateCycle(c.id, { commissionEarned: Number(e.target.value) })} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={{ border: `1px solid ${C.paperLine}`, backgroundColor: C.white }} />
                      </div>
                    </div>

                    {c.winnerMemberId && (
                      <div className="grid sm:grid-cols-2 gap-3 mb-4 p-3 rounded-md" style={{ backgroundColor: C.amberWarnSoft }}>
                        <div>
                          <label className="text-[11px] uppercase flex items-center justify-between" style={{ color: C.amberWarn }}>
                            <span>Payout amount given (₹)</span>
                            <button onClick={() => updateCycle(c.id, { payoutAmount: chit.chitValue - Number(c.discountBid || 0) })} className="text-[10px] underline normal-case" style={{ color: C.amberWarn }}>use {fmtINR(chit.chitValue - Number(c.discountBid || 0))}</button>
                          </label>
                          <input type="number" value={c.payoutAmount} onChange={(e) => updateCycle(c.id, { payoutAmount: Number(e.target.value) })} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={{ border: `1px solid ${C.paperLine}`, backgroundColor: C.white }} />
                        </div>
                        <div>
                          <label className="text-[11px] uppercase" style={{ color: C.amberWarn }}>Date payout was taken</label>
                          <input type="date" value={c.payoutDate ? c.payoutDate.slice(0, 10) : ''} onChange={(e) => updateCycle(c.id, { payoutDate: e.target.value ? new Date(e.target.value).toISOString() : null })} className="w-full mt-1 px-2 py-1.5 rounded-md text-sm" style={{ border: `1px solid ${C.paperLine}`, backgroundColor: C.white }} />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                      <div className="text-[11px] uppercase" style={{ color: C.inkSoft }}>Member payments this month — due amount and paid-so-far can differ</div>
                      <ApplyToAll cycleId={c.id} onApply={applyAmountToAll} defaultValue={Math.round(chit.chitValue / chit.duration)} />
                    </div>
                    <div className="rounded-md overflow-hidden" style={{ border: `1px solid ${C.paperLine}` }}>
                      {c.payments.map((p) => {
                        const m = chit.members.find((mm) => mm.id === p.memberId);
                        if (!m) return null;
                        const status = paymentStatus(p);
                        const meta = statusMeta(status);
                        return (
                          <div key={p.memberId} className="flex items-center justify-between px-3 py-2 text-sm gap-2 flex-wrap" style={{ backgroundColor: C.white, borderBottom: `1px solid ${C.paperLine}` }}>
                            <span style={{ color: C.ink }}>{m.name}</span>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span style={{ color: C.inkSoft, fontSize: '11px' }}>Due ₹</span>
                              <input
                                type="number"
                                value={p.amount}
                                onChange={(e) => updatePaymentAmount(c.id, p.memberId, Number(e.target.value))}
                                className="w-20 px-2 py-1 rounded-md text-xs text-right"
                                style={{ border: `1px solid ${C.paperLine}`, fontFamily: MONO }}
                              />
                              <span style={{ color: C.inkSoft, fontSize: '11px' }}>Paid ₹</span>
                              <input
                                type="number"
                                value={p.amountPaid}
                                onChange={(e) => updatePaymentPaid(c.id, p.memberId, Number(e.target.value))}
                                className="w-20 px-2 py-1 rounded-md text-xs text-right"
                                style={{ border: `1px solid ${C.paperLine}`, fontFamily: MONO }}
                              />
                              <span style={{ color: C.inkSoft, fontSize: '11px' }}>on</span>
                              <input
                                type="date"
                                value={p.paidDate ? p.paidDate.slice(0, 10) : ''}
                                onChange={(e) => updatePaymentDate(c.id, p.memberId, e.target.value)}
                                className="px-2 py-1 rounded-md text-xs"
                                style={{ border: `1px solid ${C.paperLine}`, fontFamily: MONO }}
                              />
                              {status !== 'paid' && (
                                <button onClick={() => markFull(c.id, p.memberId)} className="text-[11px] font-medium px-2 py-1 rounded-md" style={{ backgroundColor: C.profitSoft, color: C.profit }}>Mark full</button>
                              )}
                              <Stamp text={meta.label} color={meta.color} bg={meta.bg} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'members' && !selectedMember && (
        <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${C.paperLine}` }}>
          {chit.members.map((m) => {
            const risk = getMemberRisk(chit, m.id);
            const stats = getMemberStats(chit, m.id);
            return (
              <button
                key={m.id}
                onClick={() => setSelectedMemberId(m.id)}
                className="w-full flex items-center justify-between px-4 py-3 gap-3 flex-wrap text-left transition-colors hover:bg-black/[0.02]"
                style={{ backgroundColor: C.white, borderBottom: `1px solid ${C.paperLine}` }}
              >
                <div>
                  <div className="text-sm font-medium" style={{ color: C.ink }}>{m.name}</div>
                  <div className="text-xs" style={{ color: C.inkSoft, fontFamily: MONO }}>{m.phone || 'no phone on file'}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold" style={{ color: C.ink, fontFamily: MONO }}>
                    {fmtINR(stats.totalPaid)} <span className="text-xs font-normal" style={{ color: C.inkSoft }}>paid</span>
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: C.inkSoft }}>
                    {stats.fullyPaidCount} paid · {stats.partialCount} partial · {stats.unpaidCount} unpaid
                  </div>
                </div>
                <Stamp text={risk.label} color={risk.color} bg={risk.bg} />
                <ChevronRight size={16} style={{ color: C.inkSoft }} />
              </button>
            );
          })}
        </div>
      )}
      {tab === 'members' && selectedMember && (
        <MemberDrilldown chit={chit} member={selectedMember} onBack={() => setSelectedMemberId(null)} />
      )}

      {tab === 'extras' && <ExtrasPanel chit={chit} onAdd={addExtra} onRemove={removeExtra} />}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Reminders — every outstanding due, any time, sortable, send whenever   */
/* ---------------------------------------------------------------------- */
function Reminders({ chits, onMarkFull, onRecordPayment }) {
  const [drafts, setDrafts] = useState({});
  const [loadingKey, setLoadingKey] = useState(null);
  const [filter, setFilter] = useState('all');
  const [payInputs, setPayInputs] = useState({});
  const [payDateInputs, setPayDateInputs] = useState({});
  const [aiErrors, setAiErrors] = useState({});

  const rows = [];
  chits.forEach((chit) => {
    chit.cycles.forEach((c) => {
      const dleft = daysFromToday(c.dueDate);
      c.payments.forEach((p) => {
        const amt = Number(p.amount) || chit.chitValue / chit.duration;
        const paidAmt = Number(p.amountPaid) || 0;
        const due = amt - paidAmt;
        if (due <= 0) return;
        const m = chit.members.find((mm) => mm.id === p.memberId);
        if (!m) return;
        rows.push({ chit, cycle: c, member: m, dleft, due, amt, paidAmt, status: paymentStatus(p), key: c.id + '_' + m.id });
      });
    });
  });
  rows.sort((a, b) => a.dleft - b.dleft);
  const filtered = rows.filter((r) => {
    if (filter === 'overdue') return r.dleft < 0;
    if (filter === 'soon') return r.dleft >= 0 && r.dleft <= 7;
    if (filter === 'partial') return r.status === 'partial';
    return true;
  });

  const draftMessage = async (row) => {
    setLoadingKey(row.key);
    setAiErrors((e) => ({ ...e, [row.key]: null }));
    const statusText = row.dleft < 0 ? `${Math.abs(row.dleft)} day(s) overdue` : row.dleft === 0 ? 'due today' : `due in ${row.dleft} day(s)`;
    try {
      const text = await askAI(
        'You write short, polite WhatsApp reminder messages (under 45 words, no markdown) for a chit fund owner to send to a member about a remaining due amount. Sign off as the chit organiser.',
        `Member name: ${row.member.name}. Chit name: ${row.chit.name}. Remaining due: ${fmtINR(row.due)}${row.status === 'partial' ? ` (already paid ${fmtINR(row.paidAmt)} of ${fmtINR(row.amt)})` : ''}. Status: ${statusText}. Tone: ${row.dleft < 0 ? 'firm but respectful' : 'gentle and friendly'}.`
      );
      setDrafts((d) => ({ ...d, [row.key]: text }));
    } catch (err) {
      setAiErrors((e) => ({ ...e, [row.key]: (err && err.message) || 'AI request failed.' }));
      setDrafts((d) => ({ ...d, [row.key]: `Hi ${row.member.name}, this is a reminder that ${fmtINR(row.due)} is still due for ${row.chit.name} (${statusText}). Please pay at your earliest convenience. Thank you.` }));
    }
    setLoadingKey(null);
  };

  return (
    <div>
      <PageHeader eyebrow="Owner's Register" title="Reminders" />
      <div className="text-xs mb-4 px-3 py-2 rounded-md inline-block" style={{ backgroundColor: C.amberWarnSoft, color: C.amberWarn }}>
        Every outstanding due is listed here — send a reminder for any of them whenever you like, not just close to the due date.
      </div>
      <div className="flex gap-2 mb-4 flex-wrap">
        {[['all', 'All pending'], ['overdue', 'Overdue'], ['soon', 'Due ≤7d'], ['partial', 'Partially paid']].map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)} className="px-3 py-1.5 rounded-md text-xs font-medium" style={{ backgroundColor: filter === id ? C.maroon : C.white, color: filter === id ? C.white : C.ink, border: `1px solid ${filter === id ? C.maroon : C.paperLine}` }}>{label}</button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <EmptyState icon={<Bell size={26} />} title="Nothing here" body="No outstanding dues match this filter." />
      ) : (
        <div className="space-y-2">
          {filtered.map((row) => {
            const status = row.dleft < 0
              ? { t: `${Math.abs(row.dleft)}d overdue`, col: C.loss, bg: C.lossSoft }
              : row.dleft === 0
                ? { t: 'Due today', col: C.amberWarn, bg: C.amberWarnSoft }
                : { t: `Due in ${row.dleft}d`, col: C.gold, bg: '#F4E9CF' };
            const sMeta = statusMeta(row.status);
            const draft = drafts[row.key];
            const payVal = payInputs[row.key] ?? '';
            return (
              <div key={row.key} className="rounded-lg p-4" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}` }}>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div className="text-sm font-medium" style={{ color: C.ink }}>{row.member.name} <span style={{ color: C.inkSoft, fontWeight: 400 }}>· {row.chit.name}</span></div>
                    <div className="text-xs mt-0.5" style={{ color: C.inkSoft }}>
                      {fmtINR(row.due)} remaining ({fmtINR(row.paidAmt)} / {fmtINR(row.amt)} paid) · due {fmtDate(row.cycle.dueDate)} {row.member.phone ? `· ${row.member.phone}` : '· no phone on file'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Stamp text={sMeta.label} color={sMeta.color} bg={sMeta.bg} />
                    <Stamp text={status.t} color={status.col} bg={status.bg} />
                  </div>
                </div>
                {aiErrors[row.key] && (
                  <div className="mt-3 text-xs px-3 py-2 rounded-md" style={{ backgroundColor: C.lossSoft, color: C.loss }}>
                    AI draft failed ({aiErrors[row.key]}) — showing a plain fallback message below instead.
                  </div>
                )}
                {draft && <div className="mt-3 text-sm p-3 rounded-md" style={{ backgroundColor: C.paper, color: C.ink, border: `1px solid ${C.paperLine}` }}>{draft}</div>}
                <div className="flex flex-wrap gap-2 mt-3 items-center">
                  <button onClick={() => draftMessage(row)} disabled={loadingKey === row.key} className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md" style={{ backgroundColor: C.maroonDeep, color: C.white, opacity: loadingKey === row.key ? 0.6 : 1 }}>
                    {loadingKey === row.key ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    {draft ? 'Redraft with AI' : 'Draft with AI'}
                  </button>
                  {row.member.phone && (
                    <a href={waLink(row.member.phone, draft || `Reminder: ${fmtINR(row.due)} is still due for ${row.chit.name} (${status.t.toLowerCase()}).`)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md" style={{ backgroundColor: C.profit, color: C.white }}>
                      <Send size={13} /> Send on WhatsApp
                    </a>
                  )}
                  <button onClick={() => onMarkFull(row.chit.id, row.cycle.id, row.member.id, payDateInputs[row.key] || null)} className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md" style={{ border: `1px solid ${C.paperLine}`, color: C.ink }}>
                    <Check size={13} /> Mark fully paid
                  </button>
                  <input
                    type="number"
                    placeholder="Partial ₹"
                    value={payVal}
                    onChange={(e) => setPayInputs((d) => ({ ...d, [row.key]: e.target.value }))}
                    className="w-24 px-2 py-1.5 rounded-md text-xs"
                    style={{ border: `1px solid ${C.paperLine}` }}
                  />
                  <input
                    type="date"
                    value={payDateInputs[row.key] || new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setPayDateInputs((d) => ({ ...d, [row.key]: e.target.value }))}
                    className="px-2 py-1.5 rounded-md text-xs"
                    style={{ border: `1px solid ${C.paperLine}` }}
                  />
                  <button
                    onClick={() => { if (Number(payVal) > 0) { onRecordPayment(row.chit.id, row.cycle.id, row.member.id, Number(payVal), payDateInputs[row.key] || new Date().toISOString().slice(0, 10)); setPayInputs((d) => ({ ...d, [row.key]: '' })); } }}
                    className="text-xs font-medium px-3 py-1.5 rounded-md"
                    style={{ backgroundColor: C.amberWarnSoft, color: C.amberWarn }}
                  >
                    Log payment
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* AI assistant                                                           */
/* ---------------------------------------------------------------------- */
function AIAssistant({ chits }) {
  const [messages, setMessages] = useState([
    { role: 'assistant', text: "Ask me about your chits — like which one is most profitable, who's overdue, who's only paid part of what they owe, or how a chit will look at the end of its term." },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const send = async () => {
    if (!input.trim() || loading) return;
    const q = input.trim();
    setMessages((m) => [...m, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);
    const summary = chits.map((c) => {
      const f = getFinancials(c);
      const endISO = addMonthsISO(c.startDate, c.duration);
      return {
        name: c.name, chitValue: c.chitValue, duration: c.duration, members: c.members.length,
        startDate: c.startDate.slice(0, 10), endsOn: endISO.slice(0, 10),
        netProfitLoss: Math.round(f.net), pendingDuesAmount: Math.round(f.pendingAmount),
        overdueAmount: Math.round(f.overdueAmount), overdueInstallments: f.overdueCount,
        partiallyPaidInstallments: f.partialCount,
      };
    });
    try {
      const reply = await askAI(
        "You are a financial assistant for the owner of one or more chit funds (rotating savings schemes, common in India). You are given JSON data summarizing their chits. Answer the owner's question concisely and concretely, in plain language, using ₹ for money. Refer to chit names directly. If data is insufficient to answer, say so plainly.",
        `Chit data:\n${JSON.stringify(summary)}\n\nOwner's question: ${q}`
      );
      setMessages((m) => [...m, { role: 'assistant', text: reply }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', text: `I couldn't reach the AI service: ${(err && err.message) || 'unknown error'}. Please try again in a moment.` }]);
    }
    setLoading(false);
  };

  return (
    <div className="max-w-2xl">
      <PageHeader eyebrow="Owner's Register" title="AI Assistant" />
      <div className="rounded-lg flex flex-col" style={{ backgroundColor: C.white, border: `1px solid ${C.paperLine}`, height: '60vh', minHeight: 380 }}>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m, i) => (
            <div key={i} className={'flex ' + (m.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div className="max-w-[85%] text-sm px-3 py-2 rounded-lg" style={{ backgroundColor: m.role === 'user' ? C.maroon : C.paper, color: m.role === 'user' ? C.white : C.ink, border: m.role === 'user' ? 'none' : `1px solid ${C.paperLine}` }}>{m.text}</div>
            </div>
          ))}
          {loading && <div className="text-xs flex items-center gap-2" style={{ color: C.inkSoft }}><Loader2 size={13} className="animate-spin" />Thinking…</div>}
        </div>
        <div className="flex gap-2 p-3" style={{ borderTop: `1px solid ${C.paperLine}` }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
            placeholder="Ask about profit, dues, risky members…"
            className="flex-1 px-3 py-2 rounded-md text-sm outline-none"
            style={{ border: `1px solid ${C.paperLine}` }}
          />
          <button onClick={send} disabled={loading} className="px-3 py-2 rounded-md" style={{ backgroundColor: C.maroon, color: C.white, opacity: loading ? 0.6 : 1 }}><Send size={16} /></button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* App                                                                    */
/* ---------------------------------------------------------------------- */
/* ---------------------------------------------------------------------- */
/* App                                                                    */
/* ---------------------------------------------------------------------- */
export default function App() {
  const [chits, setChits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('dashboard');
  const [selectedId, setSelectedId] = useState(null);

  // Load from local browser storage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('sagamaya_chits');
      if (saved) {
        setChits(JSON.parse(saved).map(normalizeChit));
      }
    } catch (e) {
      console.error("Could not load local storage data", e);
    }
    setLoading(false);
  }, []);

  // Save to local browser storage
  const persist = (updatedChits) => {
    try {
      localStorage.setItem('sagamaya_chits', JSON.stringify(updatedChits));
    } catch (e) {
      console.error("Could not save to local storage", e);
    }
  };

  const handleCreate = (chit) => {
    setChits((cs) => {
      const newChits = [...cs, chit];
      persist(newChits);
      return newChits;
    });
    setView('chits');
  };

  const handleUpdate = (chit) => {
    setChits((cs) => {
      const newChits = cs.map((c) => (c.id === chit.id ? chit : c));
      persist(newChits);
      return newChits;
    });
  };

  const handleDelete = (id) => {
    setChits((cs) => {
      const newChits = cs.filter((c) => c.id !== id);
      persist(newChits);
      return newChits;
    });
    setView('chits');
  };

  const handleMarkFull = (chitId, cycleId, memberId, dateStr) => {
    setChits((cs) => {
      const newChits = cs.map((c) => {
        if (c.id !== chitId) return c;
        const cycles = c.cycles.map((cy) => {
          if (cy.id !== cycleId) return cy;
          const payments = cy.payments.map((p) => (p.memberId === memberId ? { ...p, amountPaid: Number(p.amount) || 0, paidDate: dateStr ? new Date(dateStr).toISOString() : new Date().toISOString() } : p));
          return { ...cy, payments };
        });
        return { ...c, cycles };
      });
      persist(newChits);
      return newChits;
    });
  };

  const handleRecordPayment = (chitId, cycleId, memberId, addAmount, dateStr) => {
    setChits((cs) => {
      const newChits = cs.map((c) => {
        if (c.id !== chitId) return c;
        const cycles = c.cycles.map((cy) => {
          if (cy.id !== cycleId) return cy;
          const payments = cy.payments.map((p) => {
            if (p.memberId !== memberId) return p;
            const newPaid = (Number(p.amountPaid) || 0) + Number(addAmount);
            return { ...p, amountPaid: newPaid, paidDate: dateStr ? new Date(dateStr).toISOString() : new Date().toISOString() };
          });
          return { ...cy, payments };
        });
        return { ...c, cycles };
      });
      persist(newChits);
      return newChits;
    });
  };

  const selectedChit = chits.find((c) => c.id === selectedId);

  return (
    <div className="flex min-h-screen" style={{ backgroundColor: C.paper }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Inter:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        * { font-family: 'Inter', sans-serif; }
        ::-webkit-scrollbar { width: 8px; height: 8px; }
        ::-webkit-scrollbar-thumb { background: ${C.paperLine}; border-radius: 4px; }
      `}</style>
      <Sidebar view={view} setView={(v) => { setView(v); if (v !== 'chitDetail') setSelectedId(null); }} onAddChit={() => setView('addChit')} />
      <main className="flex-1 p-4 sm:p-8 pb-20 md:pb-8 overflow-x-hidden">
        {loading ? (
          <div className="flex items-center gap-2 text-sm" style={{ color: C.inkSoft }}><Loader2 size={15} className="animate-spin" />Loading your ledger…</div>
        ) : (
          <>
            {view === 'dashboard' && <Dashboard chits={chits} setView={setView} setSelectedId={setSelectedId} onAddChit={() => setView('addChit')} />}
            {view === 'chits' && <ChitsList chits={chits} setView={setView} setSelectedId={setSelectedId} onAddChit={() => setView('addChit')} />}
            {view === 'addChit' && <AddChit onCancel={() => setView('chits')} onCreate={handleCreate} />}
            {view === 'chitDetail' && selectedChit && <ChitDetail chit={selectedChit} onBack={() => setView('chits')} onUpdate={handleUpdate} onDelete={handleDelete} />}
            {view === 'reminders' && <Reminders chits={chits} onMarkFull={handleMarkFull} onRecordPayment={handleRecordPayment} />}
            {view === 'ai' && <AIAssistant chits={chits} />}
          </>
        )}
      </main>
    </div>
  );
}
