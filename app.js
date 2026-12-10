const sb = supabase.createClient(CFG.url, CFG.key), $ = s => document.querySelector(s), app = $('#app'), S = { s: '' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const td = () => new Date().toLocaleDateString('en-CA'), msg = m => { $('#msg').textContent = m || ''; $('#msg').hidden = !m; };
const run = async p => { const { data, error } = await p; if (error) { msg(error.message); throw error; } return data; };
const tb = (h, r) => `<div class=w><table><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr>${r || '<tr><td>Nothing yet.</td></tr>'}</table></div>`;
const card = (l, v) => `<div class=card><small>${l}</small><b>${v}</b></div>`;
const inp = (l, n, a = '') => `<label>${l}<input name=${n} ${a}></label>`;
const opts = (a, f) => a.map(x => `<option value="${x.id}">${esc(f(x))}</option>`).join('');
const wa = c => `https://wa.me/91${esc(c.mobile)}?text=${encodeURIComponent(`Hello ${c.name}! Your ${CFG.shop} account has an outstanding balance of ${inr(c.bal)}. Kindly make the payment at your convenience. Thank you for shopping with us!`)}`;
const N = v => v === '' || v == null ? null : Number(v);

const P = {
  dash: async () => {
    const [c, p, l, t] = await Promise.all([run(sb.from('customer_balances').select('*')), run(sb.from('products').select('*')),
      run(sb.from('ledger').select('*,customers(name)').order('id', { ascending: false }).limit(8)), run(sb.from('shop_totals').select('*').single())]);
    const low = p.filter(x => x.qty <= x.min_qty), pend = c.filter(x => x.bal > 0).sort((a, b) => b.bal - a.bal).slice(0, 5);
    return `<h1>Dashboard</h1><div class=cards>${card('Customers', c.length)}${card('Total credit given', inr(t.credit))}${card('Payments received', inr(t.paid))}${card('Outstanding', inr(c.reduce((a, x) => a + Math.max(0, x.bal), 0)))}${card('Products', p.length)}${card('Low stock', low.length)}</div>
<h2>Pending payments</h2>${tb(['Customer', 'Balance'], pend.map(x => `<tr><td><a href="#/customer/${x.id}">${esc(x.name)}</a><td>${inr(x.bal)}`).join(''))}
<h2>Low stock alerts</h2>${tb(['Product', 'Left'], low.map(x => `<tr><td>${esc(x.name)}<td>${x.qty} (min ${x.min_qty})`).join(''))}
<h2>Recent transactions</h2>${tb(['Date', 'Customer', 'Type', 'Amount'], l.map(x => `<tr><td>${x.day}<td>${esc(x.customers.name)}<td>${x.kind}<td>${inr(x.amount)}`).join(''))}`;
  },
  customers: async () => {
    const s = S.s.replace(/[%,()*.]/g, ''), c = await run(sb.from('customer_balances').select('*').or(`name.ilike.%${s}%,mobile.ilike.%${s}%`).order('name'));
    return `<h1>Customers</h1><form data-f=search class=row><input name=s placeholder="Search name or mobile" value="${esc(S.s)}"><button>Search</button></form>
${tb(['Name', 'Mobile', 'Balance', 'Status'], c.map(x => `<tr><td><a href="#/customer/${x.id}">${esc(x.name)}</a><td>${esc(x.mobile)}<td>${inr(x.bal)}<td>${x.active ? 'Active' : 'Inactive'}`).join(''))}
<h2>Add customer</h2><form data-f=cust class=card>${inp('Name', 'name', 'required maxlength=80')}${inp('Mobile (10 digits)', 'mobile', 'required pattern="[0-9]{10}"')}${inp('Address', 'address')}${inp('Email (optional)', 'email', 'type=email')}${inp('Previous balance ₹', 'prev_balance', 'type=number step=0.01 min=0')}<button>Add</button></form>`;
  },
  customer: async id => {
    const [c, l] = await Promise.all([run(sb.from('customer_balances').select('*').eq('id', Number(id)).single()), run(sb.from('ledger').select('*,products(name)').eq('customer_id', Number(id)).order('day').order('id'))]);
    let b = Number(c.prev_balance);
    return `<h1>${esc(c.name)}</h1><p>${esc(c.mobile)} · ${esc(c.address)} · ${c.active ? 'Active' : 'Inactive'}</p><div class=cards>${card('Remaining balance', inr(c.bal))}</div>
<p class=np><button data-act=print>Print statement</button> ${c.bal > 0 ? `<a class=btn href="${wa(c)}" target=_blank rel=noopener>WhatsApp reminder</a>` : ''} <button data-act=toggle data-id=${c.id} data-v=${c.active ? 0 : 1}>${c.active ? 'Deactivate' : 'Activate'}</button></p>
${tb(['Date', 'Type', 'Detail', 'Amount', 'Balance'], `<tr><td colspan=4>Previous balance<td>${inr(c.prev_balance)}` + l.map(x => { b += x.kind == 'credit' ? Number(x.amount) : -x.amount; return `<tr><td>${x.day}<td>${x.kind}<td>${esc([x.products?.name, x.qty, x.mode, x.note].filter(Boolean).join(' '))}<td>${inr(x.amount)}<td>${inr(b)}`; }).join(''))}`;
  },
  credit: async () => {
    const [c, p] = await Promise.all([run(sb.from('customers').select('id,name,mobile').eq('active', true).order('name')), run(sb.from('products').select('*').gt('qty', 0).order('name'))]);
    return `<h1>Credit entry</h1><form data-f=credit class=card><label>Customer<select name=customer required>${opts(c, x => `${x.name} (${x.mobile})`)}</select></label>
<label>Product (optional, reduces stock)<select name=product><option value="">-- none --</option>${opts(p, x => `${x.name} · ${x.qty} left · ${inr(x.price)}`)}</select></label>${inp('Quantity', 'qty', 'type=number step=any min=0')}${inp('Amount ₹ (blank = price × qty)', 'amount', 'type=number step=0.01 min=0.01')}${inp('Date', 'day', `type=date value=${td()}`)}${inp('Description', 'note')}<button>Record credit</button></form>`;
  },
  payment: async () => {
    const c = (await run(sb.from('customer_balances').select('id,name,bal').order('name'))).filter(x => x.bal > 0);
    return `<h1>Payment entry</h1><form data-f=pay class=card><label>Customer<select name=customer required>${opts(c, x => `${x.name} — owes ${inr(x.bal)}`)}</select></label>${inp('Amount ₹', 'amount', 'type=number step=0.01 min=0.01 required')}
<label>Mode<select name=mode><option>Cash<option>UPI<option>Bank Transfer</select></label>${inp('Date', 'day', `type=date value=${td()}`)}${inp('Notes', 'note')}<button>Record payment</button></form>`;
  },
  due: async () => {
    const lim = new Date(Date.now() - 30 * 864e5).toLocaleDateString('en-CA'), c = (await run(sb.from('customer_balances').select('*').gt('bal', 0).order('bal', { ascending: false })));
    return `<h1>Due list</h1>${tb(['Customer', 'Mobile', 'Outstanding', 'Last credit', 'Status', 'Remind'], c.map(x => { const s = (x.last_credit || '0') < lim ? 'Overdue' : x.has_paid ? 'Partially Paid' : 'Pending';
      return `<tr><td><a href="#/customer/${x.id}">${esc(x.name)}</a><td>${esc(x.mobile)}<td>${inr(x.bal)}<td>${x.last_credit || '-'}<td class=${s == 'Overdue' ? 'overdue' : ''}>${s}<td><a href="${wa(x)}" target=_blank rel=noopener>WhatsApp</a> · <a href="tel:${esc(x.mobile)}">Call</a>`; }).join(''))}<p>Overdue = last credit older than 30 days. WhatsApp opens a pre-filled message; you press send. No automated SMS.</p>`;
  },
  stock: async () => {
    const p = await run(sb.from('products').select('*').order('name')), soon = new Date(Date.now() + 30 * 864e5).toLocaleDateString('en-CA');
    return `<h1>Stock</h1>${tb(['Product', 'Category', 'Qty', 'Min', 'Price', 'Expiry', 'Inward'], p.map(x => `<tr class="${x.qty <= x.min_qty ? 'low' : ''}"><td>${esc(x.name)}<td>${esc(x.category)}<td>${x.qty}<td>${x.min_qty}<td>${inr(x.price)}<td>${x.expiry || ''}${x.expiry && x.expiry <= soon ? ' ⚠' : ''}<td><form data-f=sin data-id=${x.id} class=inline><input name=qty type=number step=any min=0.01 required><button>+</button></form>`).join(''))}
<h2>Add product</h2><form data-f=prod class=card>${inp('Name', 'name', 'required')}${inp('Category', 'category')}${inp('Brand', 'brand')}${inp('Purchase price ₹', 'buy', 'type=number step=0.01 min=0')}${inp('Selling price ₹', 'price', 'type=number step=0.01 min=0 required')}${inp('Quantity', 'qty', 'type=number step=any min=0')}${inp('Minimum level', 'min_qty', 'type=number step=any min=0')}${inp('Expiry', 'expiry', 'type=date')}${inp('Supplier', 'supplier')}<button>Add</button></form>`;
  },
  reports: async () => `<h1>Reports</h1><p>CSV downloads (open in Excel). Capped at 1000 rows each.</p><ul>${Object.keys(R).map(n => `<li><a href=# data-act=csv data-id=${n}>${n}</a></li>`).join('')}</ul>`,
  settings: async () => `<h1>Settings</h1><form data-f=pw class=card>${inp('New password (10+ chars)', 'password', 'type=password minlength=10 required')}<button>Change password</button></form>`,
};
const led = () => run(sb.from('ledger').select('day,kind,amount,mode,note,customers(name)').order('day', { ascending: false }));
const LH = ['Date', 'Customer', 'Type', 'Amount', 'Mode', 'Note'], lr = l => [LH, l.map(r => [r.day, r.customers.name, r.kind, r.amount, r.mode || '', r.note || ''])];
const R = {
  'daily-credit': async () => lr((await led()).filter(r => r.kind == 'credit' && r.day == td())),
  'monthly-credit': async () => lr((await led()).filter(r => r.kind == 'credit' && r.day.slice(0, 7) == td().slice(0, 7))),
  'daily-payment': async () => lr((await led()).filter(r => r.kind == 'payment' && r.day == td())),
  'monthly-transactions': async () => lr((await led()).filter(r => r.day.slice(0, 7) == td().slice(0, 7))),
  'customer-outstanding': async () => [['Name', 'Mobile', 'Outstanding'], (await run(sb.from('customer_balances').select('*').gt('bal', 0))).map(x => [x.name, x.mobile, x.bal])],
  'stock-availability': async () => [['Product', 'Qty', 'Min', 'Price', 'Expiry'], (await run(sb.from('products').select('*').order('name'))).map(x => [x.name, x.qty, x.min_qty, x.price, x.expiry || ''])],
  'low-stock': async () => [['Product', 'Qty', 'Min', 'Supplier'], (await run(sb.from('products').select('*'))).filter(x => x.qty <= x.min_qty).map(x => [x.name, x.qty, x.min_qty, x.supplier || ''])],
};
const csv = async n => {
  const [h, r] = await R[n](), q = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const u = URL.createObjectURL(new Blob([[h, ...r].map(x => x.map(q).join(',')).join('\n')], { type: 'text/csv' })), a = document.createElement('a');
  a.href = u; a.download = n + '.csv'; a.click(); URL.revokeObjectURL(u);
};

const F = {
  search: d => { S.s = d.s; render(); },
  cust: async d => { await run(sb.from('customers').insert({ name: d.name.trim(), mobile: d.mobile, address: d.address, email: d.email, prev_balance: N(d.prev_balance) || 0 })); msg('Customer added.'); render(); },
  credit: async d => { await run(sb.rpc('add_credit', { p_customer: +d.customer, p_product: N(d.product), p_qty: N(d.qty), p_amount: N(d.amount), p_note: d.note, p_day: d.day || null })); location.hash = '#/customer/' + d.customer; },
  pay: async d => { await run(sb.rpc('add_payment', { p_customer: +d.customer, p_amount: N(d.amount), p_mode: d.mode, p_note: d.note, p_day: d.day || null })); location.hash = '#/customer/' + d.customer; },
  prod: async d => { await run(sb.from('products').insert({ name: d.name.trim(), category: d.category, brand: d.brand, buy: N(d.buy) || 0, price: N(d.price), qty: N(d.qty) || 0, min_qty: N(d.min_qty) || 0, expiry: d.expiry || null, supplier: d.supplier })); msg('Product added.'); render(); },
  sin: async (d, f) => { await run(sb.rpc('stock_in', { p_id: +f.dataset.id, p_qty: +d.qty })); msg('Stock updated.'); render(); },
  pw: async d => { await run(sb.auth.updateUser({ password: d.password })); msg('Password changed.'); },
  login: async (d, f, s) => {
    if (s?.value == 'register') { const { error } = await sb.auth.signUp({ email: d.email, password: d.password }); msg(error ? error.message : 'Registered. Check your email if confirmation is on, then log in.'); }
    else { const { error } = await sb.auth.signInWithPassword({ email: d.email, password: d.password }); if (error) msg(error.message); }
  },
};
document.addEventListener('submit', async e => { e.preventDefault(); const f = e.target, h = F[f.dataset.f]; if (h) try { await h(Object.fromEntries(new FormData(f)), f, e.submitter); } catch (_) { } });
document.addEventListener('click', async e => {
  const a = e.target.closest('[data-act]'); if (!a) return; e.preventDefault(); const k = a.dataset.act;
  try {
    if (k == 'out') await sb.auth.signOut(); else if (k == 'print') print(); else if (k == 'csv') await csv(a.dataset.id);
    else if (k == 'toggle') { await run(sb.from('customers').update({ active: a.dataset.v == '1' }).eq('id', +a.dataset.id)); render(); }
  } catch (_) { }
});
async function render() {
  const { data: { session } } = await sb.auth.getSession(); $('#nav').hidden = !session;
  if (!session) { app.innerHTML = `<h1>${esc(CFG.shop)}</h1><p>Smart Digital Management for Your Kirana Store.</p><form data-f=login class=card>${inp('Email', 'email', 'type=email required')}${inp('Password', 'password', 'type=password minlength=10 required')}<button value=login>Login</button> <button value=register>Register</button></form><p>Register once for yourself, then disable sign-ups in Supabase.</p>`; return; }
  const [p, id] = location.hash.slice(2).split('/'); try { app.innerHTML = await (P[p || 'dash'] || P.dash)(id); } catch (e) { app.innerHTML = ''; }
}
addEventListener('hashchange', () => { msg(); render(); }); sb.auth.onAuthStateChange(() => render());
