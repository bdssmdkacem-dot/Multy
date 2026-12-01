(() => {
  'use strict';

  const config = window.MULTY_SUPABASE_CONFIG;
  const client = window.supabase && config?.url && config?.publishableKey
    ? (window.__multySupabaseClient || (window.__multySupabaseClient = window.supabase.createClient(
      config.url, config.publishableKey,
      { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } }
    )))
    : null;
  const root = document.querySelector('#modulePage');
  if (!root) return;

  const $ = selector => root.querySelector(selector);
  const statusLabels = { paid: 'Payée', pending: 'En attente', review: 'À vérifier' };
  let connected = false;
  let companyId = null;
  let companies = [];
  let expenses = [];

  function toast(message) {
    const node = document.querySelector('#toast');
    node.textContent = message;
    node.classList.add('show');
    setTimeout(() => node.classList.remove('show'), 3200);
  }

  function formatMoney(value) {
    return new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      .format(Number(value) || 0) + ' DH';
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
      .format(new Date(value + 'T12:00:00'));
  }

  function localDate() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function updateMetrics() {
    const month = localDate().slice(0, 7);
    const monthExpenses = expenses.filter(expense => expense.spent_on.startsWith(month));
    $('#expensesTotal').textContent = formatMoney(monthExpenses.reduce((sum, expense) => sum + Number(expense.amount), 0));
    $('#expensesReview').textContent = String(expenses.filter(expense => expense.status === 'review').length);
    $('#expensesCount').textContent = String(expenses.length);
  }

  function appendRow(expense) {
    const row = document.createElement('tr');
    row.dataset.expenseId = expense.id || '';
    row.dataset.search = `${expense.supplier} ${expense.description} ${expense.category}`.toLocaleLowerCase('fr');
    const supplier = document.createElement('td');
    supplier.textContent = expense.supplier;
    const date = document.createElement('td');
    date.textContent = formatDate(expense.spent_on);
    const category = document.createElement('td');
    category.textContent = expense.category;
    const status = document.createElement('td');
    if (connected && expense.id) {
      const select = document.createElement('select');
      select.dataset.expenseStatus = expense.id;
      select.setAttribute('aria-label', `Statut ${expense.supplier}`);
      for (const value of Object.keys(statusLabels)) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = statusLabels[value];
        option.selected = value === expense.status;
        select.append(option);
      }
      status.append(select);
    } else {
      status.textContent = statusLabels[expense.status];
    }
    const amount = document.createElement('td');
    amount.className = 'amount';
    amount.textContent = formatMoney(expense.amount);
    row.append(supplier, date, category, status, amount);
    $('#moduleRows').append(row);
  }

  function render() {
    const rows = $('#moduleRows');
    if (!rows) return;
    rows.replaceChildren();
    expenses.forEach(appendRow);
    $('#expensesEmpty').style.display = expenses.length ? 'none' : 'block';
    updateMetrics();
    applyFilters();
  }

  function applyFilters() {
    const query = ($('#moduleSearch')?.value || '').trim().toLocaleLowerCase('fr');
    const category = $('#moduleFilter')?.value || 'all';
    for (const row of $('#moduleRows')?.children || []) {
      row.hidden = !(row.dataset.search.includes(query) &&
        (category === 'all' || row.children[2].textContent === category));
    }
  }

  function setNotice(text) {
    const notice = $('#expensesNotice');
    if (notice) notice.textContent = text;
  }

  function demoExpenses() {
    const today = localDate();
    return [
      { supplier: 'Notion Labs', description: 'Abonnement logiciel', amount: 18, category: 'Logiciels', status: 'paid', spent_on: today },
      { supplier: 'Cowork Central', description: 'Espace de travail', amount: 320, category: 'Locaux', status: 'paid', spent_on: today },
      { supplier: 'Cloudway', description: 'Hébergement cloud', amount: 74.9, category: 'Informatique', status: 'review', spent_on: today }
    ];
  }

  async function loadExpenses() {
    if (!companyId) {
      expenses = [];
      render();
      setNotice('Aucune entreprise n’est configurée dans cet espace. Créez-en une dans Facturation.');
      return;
    }
    setNotice('Chargement des dépenses enregistrées dans Supabase…');
    const { data, error } = await client.from('expenses')
      .select('id,supplier,description,amount,currency,category,spent_on,status')
      .eq('company_id', companyId)
      .order('spent_on', { ascending: false })
      .limit(200);
    if (error) throw error;
    expenses = data || [];
    render();
    setNotice('Dépenses enregistrées dans Supabase · entreprise : ' + (window.__multyCompanyName || 'espace actif'));
  }

  async function enterExpensesPage() {
    if (!root.classList.contains('active') || document.querySelector('#crumb')?.textContent !== 'Dépenses') return;
    if (!client) {
      connected = false;
      $('#addExpense').disabled = false;
      expenses = demoExpenses();
      render();
      setNotice('Données de démonstration uniquement. Les ajouts restent temporaires dans cette page.');
      return;
    }
    try {
      const { data: { session }, error } = await client.auth.getSession();
      if (error) throw error;
      if (!session) {
        connected = false;
        $('#addExpense').disabled = false;
        expenses = demoExpenses();
        render();
        setNotice('Données de démonstration uniquement. Connectez-vous pour enregistrer des dépenses dans Supabase.');
        return;
      }
      connected = true;
      const { data: memberships, error: membershipError } = await client.from('firm_members')
        .select('firm_id').limit(1);
      if (membershipError) throw membershipError;
      if (!memberships?.length) {
        location.href = './auth.html';
        return;
      }
      const { data: companyRows, error: companyError } = await client.from('companies')
        .select('id,name').eq('firm_id', memberships[0].firm_id)
        .order('created_at', { ascending: true }).order('id', { ascending: true });
      if (companyError) throw companyError;
      companies = companyRows || [];
      const companySelect = $('#expenseCompanySelect');
      companySelect.replaceChildren();
      for (const company of companies) {
        const option = document.createElement('option');
        option.value = company.id;
        option.textContent = company.name;
        companySelect.append(option);
      }
      companySelect.hidden = companies.length === 0;
      companyId = companies[0]?.id || null;
      $('#addExpense').disabled = !companyId;
      window.__multyCompanyName = companies[0]?.name || '';
      $('#expenseForm').hidden = !companyId;
      await loadExpenses();
    } catch (error) {
      expenses = [];
      render();
      setNotice('Impossible de charger les dépenses : ' + String(error.message || error).slice(0, 180));
    }
  }

  root.addEventListener('input', event => {
    if (event.target.matches('#moduleSearch')) applyFilters();
  });
  root.addEventListener('reset', event => {
    if (event.target.matches('#expenseForm')) setTimeout(() => { event.target.hidden = true; }, 0);
  });
  root.addEventListener('change', async event => {
    if (event.target.matches('#moduleFilter')) applyFilters();
    if (event.target.matches('#expenseCompanySelect')) {
      companyId = event.target.value || null;
      window.__multyCompanyName = companies.find(company => company.id === companyId)?.name || '';
      await loadExpenses();
      return;
    }
    const select = event.target.closest('select[data-expense-status]');
    if (!select || !connected || !companyId) return;
    const expense = expenses.find(item => item.id === select.dataset.expenseStatus);
    if (!expense) return;
    const previousStatus = expense.status;
    const nextStatus = select.value;
    select.disabled = true;
    let error;
    try {
      ({ error } = await client.from('expenses').update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', expense.id).eq('company_id', companyId));
    } catch (failure) {
      error = failure;
    } finally {
      select.disabled = false;
    }
    if (error) {
      select.value = previousStatus;
      toast('Modification refusée : ' + String(error.message || error).slice(0, 150));
      return;
    }
    expense.status = nextStatus;
    updateMetrics();
    toast('Statut de la dépense mis à jour.');
  });
  root.addEventListener('submit', async event => {
    if (!event.target.matches('#expenseForm')) return;
    event.preventDefault();
    const form = event.target;
    const supplier = $('#expenseSupplier').value.trim();
    const description = $('#expenseDescription').value.trim();
    const category = $('#expenseCategory').value.trim();
    const amount = Number($('#expenseAmount').value);
    const spentOn = $('#expenseDate').value;
    const status = $('#expenseStatus').value;
    if (supplier.length < 2 || supplier.length > 180 || description.length < 1 || description.length > 240 ||
      category.length < 1 || category.length > 80 || !Number.isFinite(amount) || amount <= 0 || amount >= 1000000000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(spentOn) || !statusLabels[status]) {
      toast('Vérifiez les champs et saisissez un montant positif valide.');
      return;
    }
    const record = { supplier, description, amount, currency: 'MAD', category, spent_on: spentOn, status };
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      if (connected) {
        if (!companyId) throw new Error('Créez une entreprise dans Facturation avant d’ajouter une dépense.');
        const { error } = await client.from('expenses').insert({ ...record, company_id: companyId });
        if (error) throw error;
        await loadExpenses();
        toast('Dépense enregistrée dans Supabase.');
      } else {
        record.id = `demo-${Date.now()}`;
        expenses.unshift(record);
        render();
        toast('Dépense ajoutée temporairement à cette page.');
      }
      form.reset();
      form.hidden = true;
    } catch (error) {
      toast('Enregistrement impossible : ' + String(error.message || error).slice(0, 180));
    } finally {
      submit.disabled = false;
    }
  }, true);

  document.querySelectorAll('.nav button[data-page="Dépenses"]').forEach(button => {
    button.addEventListener('click', () => setTimeout(enterExpensesPage, 0), true);
  });
})();
