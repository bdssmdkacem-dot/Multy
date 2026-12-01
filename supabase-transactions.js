(() => {
  'use strict';
  const config = window.MULTY_SUPABASE_CONFIG;
  if (!window.supabase || !config) return;

  const $ = selector => document.querySelector(selector);
  const client = window.__multySupabaseClient || (window.__multySupabaseClient = window.supabase.createClient(
    config.url, config.publishableKey,
    { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } }
  ));
  let connected = false;
  let companyId = null;
  let firmId = null;
  let currentRole = null;
  let currentUserId = null;
  let transactions = [];

  function toast(message) {
    const node = $('#toast');
    node.textContent = message;
    node.classList.add('show');
    setTimeout(() => node.classList.remove('show'), 3200);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function formatMoney(value) {
    return new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      .format(Math.abs(Number(value) || 0)) + ' DH';
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
      .format(new Date(value + 'T12:00:00'));
  }

  function updateDashboard() {
    const period = $('#period')?.value || 'month';
    const today = new Date();
    const months = period === 'year' ? 12 : period === 'quarter' ? 3 : 1;
    const start = new Date(today.getFullYear(), today.getMonth() - months + 1, 1);
    const inPeriod = transactions.filter(row => {
      const date = new Date(row.occurred_on + 'T12:00:00');
      return date >= start && date <= today;
    });
    const income = inPeriod.reduce((sum, row) => sum + Math.max(0, Number(row.amount) || 0), 0);
    const expenses = inPeriod.reduce((sum, row) => sum + Math.max(0, -(Number(row.amount) || 0)), 0);
    const net = income - expenses;
    const money = value => new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) + ' DH';
    $('#balanceMetric').textContent = money(net);
    $('#incomeMetric').textContent = money(income);
    $('#expenseMetric').textContent = money(expenses);
    $('#balanceFoot').textContent = 'Mouvement net enregistré · pas un solde bancaire';
    $('#incomeFoot').textContent = `${inPeriod.filter(row => Number(row.amount) > 0).length} entrée(s) enregistrée(s)`;
    $('#expenseFoot').textContent = `${inPeriod.filter(row => Number(row.amount) < 0).length} sortie(s) enregistrée(s)`;
    $('#invoiceMetric').textContent = '—';
    $('#invoiceMetric').closest('.metric').querySelector('.metric-top').firstChild.textContent = 'Factures · données séparées';
    $('#invoiceMetric').nextElementSibling.textContent = 'Les brouillons ne sont pas des encaissements';
    $('#cashMovement').textContent = money(net);
    $('#cashMovementNote').textContent = 'Calculé depuis les transactions manuelles · aucune banque connectée';
    $('#cashAccounts').hidden = true;
    const chartNote = $('#cashChartNote');
    if (chartNote) chartNote.textContent = 'Agrégé sur les 200 transactions les plus récentes chargées pour cette entreprise.';

    const chartMonths = Array.from({ length: 6 }, (_, index) => new Date(today.getFullYear(), today.getMonth() - 5 + index, 1));
    const monthlyIncome = chartMonths.map(month => transactions.reduce((total, row) => {
      const date = new Date(row.occurred_on + 'T12:00:00');
      if (date.getFullYear() !== month.getFullYear() || date.getMonth() !== month.getMonth()) return total;
      return total + Math.max(0, Number(row.amount) || 0);
    }, 0));
    const monthlyExpenses = chartMonths.map(month => transactions.reduce((total, row) => {
      const date = new Date(row.occurred_on + 'T12:00:00');
      if (date.getFullYear() !== month.getFullYear() || date.getMonth() !== month.getMonth()) return total;
      return total + Math.max(0, -(Number(row.amount) || 0));
    }, 0));
    const max = Math.max(1, ...monthlyIncome, ...monthlyExpenses);
    const toPoints = values => values.map((value, index) => `${35 + index * 106},${200 - (value / max) * 165}`).join(' ');
    const incomePoints = toPoints(monthlyIncome), expensePoints = toPoints(monthlyExpenses);
    const svg = $('#cashChart');
    const paths = svg?.querySelectorAll('path');
    if (paths?.length >= 4) {
      paths[1].setAttribute('d', `M${incomePoints.replaceAll(' ', ' L')} L565 205 L35 205Z`);
      paths[2].setAttribute('d', `M${incomePoints.replaceAll(' ', ' L')}`);
      paths[3].setAttribute('d', `M${expensePoints.replaceAll(' ', ' L')}`);
    }
    const labels = $('#cashChartLabels');
    if (labels) labels.replaceChildren(...chartMonths.map(month => {
      const label = document.createElement('span');
      label.textContent = new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(month);
      return label;
    }));
  }

  window.__multyRefreshDashboard = updateDashboard;

  function localDate() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function renderTable() {
    const body = $('#transactionRows');
    body.innerHTML = transactions.map(transaction => {
      const amount = Number(transaction.amount);
      const isIncome = amount >= 0;
      const description = escapeHtml(transaction.description);
      return `<tr data-search="${description} ${escapeHtml(transaction.category)}">
        <td><div class="transaction-name"><div class="merchant-icon">${escapeHtml(transaction.description.slice(0, 1).toLocaleUpperCase('fr'))}</div><div><strong>${description}</strong><span>Saisie manuelle · MAD</span></div></div></td>
        <td>${formatDate(transaction.occurred_on)}</td><td>${escapeHtml(transaction.category)}</td>
        <td><span class="status paid">Enregistrée</span></td>
        <td class="amount ${isIncome ? 'positive' : ''}">${isIncome ? '+' : '−'}${formatMoney(amount)}</td>
      </tr>`;
    }).join('');
    $('#emptyState').style.display = transactions.length ? 'none' : 'block';
    $('#emptyState').textContent = 'Aucune transaction ne correspond à votre recherche.';
    $('#search').dispatchEvent(new Event('input', { bubbles: true }));
    renderTransactionsModule();
  }

  function renderTransactionsModule() {
    if (!$('#modulePage').classList.contains('active') || $('#crumb').textContent !== 'Transactions') return;
    const banner = $('#modulePage .module-banner');
    if (banner) banner.textContent = 'Transactions enregistrées dans Supabase. Elles sont saisies manuellement; aucune banque n’est connectée.';
    const rows = $('#moduleRows');
    if (!rows) return;
    rows.replaceChildren();
    for (const transaction of transactions) {
      const row = document.createElement('tr');
      row.dataset.kind = Number(transaction.amount) >= 0 ? 'income' : 'expense';
      row.dataset.status = 'recorded';
      for (const value of [transaction.description, formatDate(transaction.occurred_on), transaction.category, 'Enregistrée',
        (Number(transaction.amount) >= 0 ? '+' : '−') + formatMoney(transaction.amount)]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      rows.append(row);
    }
  }

  function renderTreasuryModule() {
    if (!$('#modulePage').classList.contains('active') || $('#crumb').textContent !== 'Trésorerie') return;
    const root = $('#modulePage');
    root.innerHTML = `<div class="module-banner" role="status">Mouvements manuels uniquement · aucun compte bancaire n’est connecté. Jusqu’aux 200 opérations les plus récentes sont chargées.</div>
      <div class="module-toolbar"><select id="treasuryPeriod" aria-label="Période"><option value="30">30 derniers jours</option><option value="90">90 derniers jours</option><option value="365">12 derniers mois</option><option value="all">Toutes les opérations chargées</option></select><input id="treasurySearch" type="search" placeholder="Rechercher une opération" aria-label="Rechercher une opération"></div>
      <section class="card module-card"><h2>Comptes de trésorerie</h2><p>Aucun compte bancaire n’est connecté. Les chiffres ci-dessous résument les mouvements saisis manuellement.</p></section>
      <div class="module-kpis"><article class="card module-kpi"><span>Entrées enregistrées</span><strong id="treasuryIncome">0,00 DH</strong></article><article class="card module-kpi"><span>Sorties enregistrées</span><strong id="treasuryExpenses">0,00 DH</strong></article><article class="card module-kpi"><span>Mouvement net</span><strong id="treasuryNet">0,00 DH</strong></article></div>
      <section class="card module-card module-table"><table><thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th>Type</th><th>Montant</th></tr></thead><tbody id="treasuryRows"></tbody></table><div id="treasuryEmpty" class="empty" style="display:block">Aucune opération sur cette période.</div></section>`;
    const render = () => {
      const days = $('#treasuryPeriod').value;
      const cutoff = days === 'all' ? null : new Date(Date.now() - Number(days) * 86400000);
      const query = $('#treasurySearch').value.trim().toLocaleLowerCase('fr');
      const periodRows = transactions.filter(row => {
        const date = new Date(row.occurred_on + 'T23:59:59');
        return (!cutoff || date >= cutoff) && date <= new Date();
      });
      const visible = periodRows.filter(row => `${row.description} ${row.category}`.toLocaleLowerCase('fr').includes(query));
      const income = periodRows.reduce((sum, row) => sum + Math.max(0, Number(row.amount) || 0), 0);
      const outflow = periodRows.reduce((sum, row) => sum + Math.max(0, -(Number(row.amount) || 0)), 0);
      const money = value => new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) + ' DH';
      $('#treasuryIncome').textContent = money(income);
      $('#treasuryExpenses').textContent = money(outflow);
      $('#treasuryNet').textContent = money(income - outflow);
      const body = $('#treasuryRows');
      body.replaceChildren(...visible.map(row => {
        const tr = document.createElement('tr');
        for (const value of [formatDate(row.occurred_on), row.description, row.category, Number(row.amount) >= 0 ? 'Entrée' : 'Sortie', (Number(row.amount) >= 0 ? '+' : '−') + money(Math.abs(Number(row.amount)))]) {
          const td = document.createElement('td');
          td.textContent = value;
          tr.append(td);
        }
        return tr;
      }));
      $('#treasuryEmpty').style.display = visible.length ? 'none' : 'block';
    };
    $('#treasuryPeriod').addEventListener('change', render);
    $('#treasurySearch').addEventListener('input', render);
    render();
  }

  function renderReportsModule() {
    if (!$('#modulePage').classList.contains('active') || $('#crumb').textContent !== 'Rapports') return;
    const root = $('#modulePage');
    root.innerHTML = `<div class="module-banner" role="status">Rapport indicatif basé sur les opérations manuelles des 200 dernières transactions chargées. Il ne constitue ni un journal comptable ni une déclaration fiscale.</div>
      <div class="module-toolbar"><select id="reportPeriod" aria-label="Période du rapport"><option value="30">30 derniers jours</option><option value="90">90 derniers jours</option><option value="365">12 derniers mois</option><option value="all">Toutes les opérations chargées</option></select></div>
      <div class="module-kpis"><article class="card module-kpi"><span>Entrées enregistrées</span><strong id="reportIncome">0,00 DH</strong></article><article class="card module-kpi"><span>Sorties enregistrées</span><strong id="reportExpenses">0,00 DH</strong></article><article class="card module-kpi"><span>Mouvement net indicatif</span><strong id="reportNet">0,00 DH</strong></article></div>
      <section class="card module-card"><h2>Chiffre d’affaires HT</h2><p>Non calculé ici : les factures et les encaissements restent des sources distinctes.</p></section>
      <section class="card module-card"><h2>Sorties par catégorie</h2><div class="report-bars" id="reportCategories"></div><div id="reportCategoriesEmpty" class="empty" style="display:block">Aucune sortie enregistrée sur cette période.</div></section>
      <section class="card module-card module-table"><h2>Résumé mensuel</h2><table><thead><tr><th>Mois</th><th>Entrées</th><th>Sorties</th><th>Net indicatif</th></tr></thead><tbody id="reportMonths"></tbody></table></section>`;
    const render = () => {
      const days = $('#reportPeriod').value;
      const cutoff = days === 'all' ? null : new Date(Date.now() - Number(days) * 86400000);
      const rows = transactions.filter(row => {
        const date = new Date(row.occurred_on + 'T23:59:59');
        return (!cutoff || date >= cutoff) && date <= new Date();
      });
      const income = rows.reduce((sum, row) => sum + Math.max(0, Number(row.amount) || 0), 0);
      const outflow = rows.reduce((sum, row) => sum + Math.max(0, -(Number(row.amount) || 0)), 0);
      const money = value => new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) + ' DH';
      $('#reportIncome').textContent = money(income);
      $('#reportExpenses').textContent = money(outflow);
      $('#reportNet').textContent = money(income - outflow);

      const categories = new Map();
      for (const row of rows) {
        const amount = Math.max(0, -(Number(row.amount) || 0));
        if (!amount) continue;
        const name = row.category || 'Sans catégorie';
        categories.set(name, (categories.get(name) || 0) + amount);
      }
      const categoryRoot = $('#reportCategories');
      const sortedCategories = [...categories].sort((a, b) => b[1] - a[1]);
      const largest = Math.max(1, ...sortedCategories.map(([, amount]) => amount));
      categoryRoot.replaceChildren(...sortedCategories.map(([name, amount]) => {
        const line = document.createElement('div');
        line.className = 'report-bar';
        const label = document.createElement('span');
        label.textContent = name;
        const track = document.createElement('div');
        track.className = 'report-bar-track';
        const fill = document.createElement('span');
        fill.style.width = `${Math.max(3, amount / largest * 100)}%`;
        track.append(fill);
        const total = document.createElement('strong');
        total.textContent = money(amount);
        line.append(label, track, total);
        return line;
      }));
      $('#reportCategoriesEmpty').style.display = sortedCategories.length ? 'none' : 'block';

      const monthRows = Array.from({ length: 6 }, (_, index) => new Date(new Date().getFullYear(), new Date().getMonth() - 5 + index, 1))
        .map(month => {
          const monthTransactions = rows.filter(row => {
            const date = new Date(row.occurred_on + 'T12:00:00');
            return date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
          });
          const monthIncome = monthTransactions.reduce((sum, row) => sum + Math.max(0, Number(row.amount) || 0), 0);
          const monthOutflow = monthTransactions.reduce((sum, row) => sum + Math.max(0, -(Number(row.amount) || 0)), 0);
          return { month, monthIncome, monthOutflow };
        });
      $('#reportMonths').replaceChildren(...monthRows.map(item => {
        const tr = document.createElement('tr');
        const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(item.month);
        for (const value of [label, money(item.monthIncome), money(item.monthOutflow), money(item.monthIncome - item.monthOutflow)]) {
          const td = document.createElement('td');
          td.textContent = value;
          tr.append(td);
        }
        return tr;
      }));
    };
    $('#reportPeriod').addEventListener('change', render);
    render();
  }

  async function renderTeamModule() {
    if (!connected || !firmId || !$('#modulePage').classList.contains('active') || $('#crumb').textContent !== 'Équipe') return;
    const root = $('#modulePage');
    root.innerHTML = `<div class="module-banner" role="status">Membres et rôles réels de cet espace. Les adresses e-mail ne sont pas exposées dans le répertoire.</div>
      <div class="module-toolbar"><button class="btn btn-primary" id="showInviteForm" type="button">+ Inviter un membre</button><span class="small">Les invitations sont envoyées par le service sécurisé du cabinet.</span></div>
      <form id="memberInviteForm" class="card module-card expense-form" hidden><h2>Inviter un membre</h2><div class="expense-fields"><label>Nom affiché<input id="inviteDisplayName" maxlength="100" autocomplete="name"></label><label>Adresse e-mail<input id="inviteEmail" type="email" maxlength="254" autocomplete="email" required></label><label>Rôle<select id="inviteRole"><option value="read_only">Lecture seule</option><option value="accountant">Comptable</option><option value="firm_admin">Administrateur</option></select></label></div><div class="expense-actions"><button type="submit" class="btn btn-primary" id="sendInvite">Envoyer l’invitation</button><button type="button" class="btn" id="cancelInvite">Annuler</button></div><p id="inviteFeedback" role="status" aria-live="polite"></p></form>
      <section class="card module-card"><h2>Membres de l’espace</h2><div class="module-table"><table><thead><tr><th>Membre</th><th>Rôle</th><th>Ajouté le</th></tr></thead><tbody id="teamRows"></tbody></table></div><div id="teamEmpty" class="empty" style="display:block">Aucun membre trouvé.</div></section>
      <section class="card module-card"><h2>Autorisations par rôle</h2><p><strong>Administrateur</strong> : gestion de l’espace et des membres.</p><p><strong>Comptable</strong> : gestion des opérations et factures.</p><p><strong>Lecture seule</strong> : consultation des données.</p></section>`;
    const banner = root.querySelector('.module-banner');
    root.querySelector('#showInviteForm').disabled = currentRole !== 'firm_admin';
    root.querySelector('#showInviteForm').addEventListener('click', () => {
      root.querySelector('#memberInviteForm').hidden = false;
      root.querySelector('#inviteEmail').focus();
    });
    root.querySelector('#cancelInvite').addEventListener('click', () => {
      root.querySelector('#memberInviteForm').reset();
      root.querySelector('#memberInviteForm').hidden = true;
    });
    root.querySelector('#memberInviteForm').addEventListener('submit', async event => {
      event.preventDefault();
      const submit = root.querySelector('#sendInvite');
      const feedback = root.querySelector('#inviteFeedback');
      submit.disabled = true;
      feedback.textContent = 'Envoi de l’invitation…';
      try {
        const { error } = await client.functions.invoke('invite-firm-member', {
          body: {
            firm_id: firmId,
            email: root.querySelector('#inviteEmail').value.trim(),
            display_name: root.querySelector('#inviteDisplayName').value.trim(),
            role: root.querySelector('#inviteRole').value
          }
        });
        if (error) {
          feedback.textContent = 'Invitation non envoyée : ' + String(error.message || error).slice(0, 180);
          return;
        }
        toast('Invitation envoyée.');
        await renderTeamModule();
      } catch {
        feedback.textContent = 'Le service d’invitation est indisponible. Réessayez plus tard.';
      } finally {
        submit.disabled = false;
      }
    });
    try {
      const { data: members, error: membersError } = await client.from('firm_members')
        .select('user_id,role,created_at').eq('firm_id', firmId).order('created_at', { ascending: true });
      if (membersError) throw membersError;
      const userIds = (members || []).map(member => member.user_id);
      const { data: profiles, error: profilesError } = userIds.length
        ? await client.from('profiles').select('id,display_name').in('id', userIds)
        : { data: [], error: null };
      if (profilesError) throw profilesError;
      const names = new Map((profiles || []).map(profile => [profile.id, profile.display_name?.trim()]));
      const roleLabels = { firm_admin: 'Administrateur', accountant: 'Comptable', read_only: 'Lecture seule' };
      const body = root.querySelector('#teamRows');
      body.replaceChildren(...(members || []).map(member => {
        const row = document.createElement('tr');
        const memberCell = document.createElement('td');
        const person = document.createElement('div');
        person.className = 'transaction-name';
        const avatar = document.createElement('div');
        avatar.className = 'merchant-icon';
        const name = names.get(member.user_id) || `Membre ${member.user_id.slice(0, 8)}`;
        avatar.textContent = name.slice(0, 1).toLocaleUpperCase('fr');
        const identity = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = name;
        const detail = document.createElement('span');
        detail.textContent = member.user_id === currentUserId ? 'Votre compte' : `ID · ${member.user_id.slice(0, 8)}`;
        identity.append(strong, detail);
        person.append(avatar, identity);
        memberCell.append(person);
        const roleCell = document.createElement('td');
        if (currentRole === 'firm_admin' && member.user_id !== currentUserId) {
          const select = document.createElement('select');
          select.dataset.teamUserId = member.user_id;
          select.setAttribute('aria-label', `Rôle de ${name}`);
          for (const [role, label] of Object.entries(roleLabels)) {
            const option = document.createElement('option');
            option.value = role;
            option.textContent = label;
            option.selected = role === member.role;
            select.append(option);
          }
          roleCell.append(select);
        } else {
          roleCell.textContent = roleLabels[member.role] || 'Rôle non reconnu';
        }
        const dateCell = document.createElement('td');
        dateCell.textContent = member.created_at ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(member.created_at)) : '—';
        row.append(memberCell, roleCell, dateCell);
        return row;
      }));
      root.querySelector('#teamEmpty').style.display = members?.length ? 'none' : 'block';
      banner.textContent = currentRole === 'firm_admin'
        ? 'Membres et rôles réels de cet espace. Vous pouvez modifier le rôle des autres membres; les changements sont enregistrés et audités.'
        : 'Membres et rôles réels de cet espace. Seuls les administrateurs peuvent modifier les rôles.';
    } catch (error) {
      banner.textContent = 'Impossible de charger les membres : ' + String(error.message || error).slice(0, 180) + ' · Vérifiez les migrations et les politiques d’accès.';
    }
  }

  async function loadTransactions() {
    const { data, error } = await client.from('transactions')
      .select('id,description,amount,currency,category,occurred_on')
      .eq('company_id', companyId)
      .order('occurred_on', { ascending: false })
      .limit(200);
    if (error) throw error;
    transactions = data || [];
    renderTable();
    window.__multyTransactionsReady = true;
    updateDashboard();
    renderTreasuryModule();
    renderReportsModule();
  }

  async function start() {
    const { data: { session }, error } = await client.auth.getSession();
    if (error) throw error;
    if (!session) {
      $('#accountLink').hidden = false;
      return;
    }

    connected = true;
    currentUserId = session.user.id;
    $('#accountLink').hidden = true;
    $('#signOut').hidden = false;
    const { data: memberships, error: membershipError } = await client.from('firm_members')
      .select('firm_id,role').order('created_at', { ascending: true }).order('firm_id', { ascending: true }).limit(1);
    if (membershipError) throw membershipError;
    if (!memberships?.length) {
      location.href = './auth.html';
      return;
    }
    firmId = memberships[0].firm_id;
    currentRole = memberships[0].role;
    renderTeamModule();
    const { data: companies, error: companyError } = await client.from('companies')
      .select('id,name').eq('firm_id', firmId)
      .order('created_at', { ascending: true }).order('id', { ascending: true });
    if (companyError) throw companyError;
    if (!companies?.length) {
      $('#transactionRows').replaceChildren();
      $('#emptyState').style.display = 'block';
      $('#emptyState').textContent = 'Créez une entreprise dans Facturation avant d’ajouter des opérations.';
      $('#newBtn').disabled = true;
      $('#transactionsNotice').hidden = false;
      $('#transactionsNotice').textContent = 'Espace connecté. Ouvrez Facturation pour créer votre première entreprise.';
      $('#transactionsNotice').insertAdjacentHTML('beforeend', ' <a href="./facturation.html">Ouvrir Facturation</a>');
      $('#storageState').textContent = 'Connecté · aucune entreprise configurée';
      return;
    }

    companyId = companies[0].id;
    $('.workspace strong').firstChild.textContent = companies[0].name;
    $('#transactionsNotice').hidden = false;
    $('#transactionsNotice').textContent = 'Les transactions sont synchronisées avec Supabase. Les indicateurs sont calculés depuis les 200 opérations les plus récentes; autres modules restent des exemples à l’exception de Trésorerie et Rapports. Saisie manuelle; aucune banque connectée.';
    $('#storageState').textContent = 'Transactions sauvegardées dans Supabase · indicateurs limités aux 200 opérations les plus récentes · aucune banque connectée';
    await loadTransactions();
  }

  $('#newBtn').addEventListener('click', async event => {
    if (!connected) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!companyId) {
      toast('Créez une entreprise dans Facturation avant de continuer.');
      return;
    }
    const description = prompt('Libellé de l’opération');
    if (!description?.trim()) return;
    if (description.trim().length > 240) {
      toast('Le libellé ne peut pas dépasser 240 caractères.');
      return;
    }
    const rawAmount = prompt('Montant en DH : positif pour une entrée, négatif pour une sortie');
    if (rawAmount === null || !rawAmount.trim()) return;
    const amount = Number(rawAmount.trim().replace(',', '.'));
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) >= 1000000000) {
      toast('Saisissez un montant valide, différent de zéro.');
      return;
    }
    const category = prompt('Catégorie (ex. Prestations, Logiciels, Locaux)', 'Divers') || 'Divers';
    if (category.trim().length > 80) {
      toast('La catégorie ne peut pas dépasser 80 caractères.');
      return;
    }
    const { error } = await client.from('transactions').insert({
      company_id: companyId,
      description: description.trim(),
      amount,
      currency: 'MAD',
      category: category.trim() || 'Divers',
      occurred_on: localDate()
    });
    if (error) {
      toast('Enregistrement refusé : ' + String(error.message || error).slice(0, 180));
      return;
    }
    await loadTransactions();
    toast('Transaction enregistrée dans Supabase.');
  }, true);

  $('#signOut').addEventListener('click', async () => {
    const { error } = await client.auth.signOut();
    if (error) {
      toast('Déconnexion impossible : ' + error.message);
      return;
    }
    location.href = './auth.html';
  });

  document.querySelectorAll('.nav button[data-page="Transactions"]').forEach(button => {
    button.addEventListener('click', () => setTimeout(renderTransactionsModule, 0), true);
  });

  document.querySelectorAll('.nav button[data-page="Trésorerie"]').forEach(button => {
    button.addEventListener('click', () => setTimeout(renderTreasuryModule, 0), true);
  });

  document.querySelectorAll('.nav button[data-page="Rapports"]').forEach(button => {
    button.addEventListener('click', () => setTimeout(renderReportsModule, 0), true);
  });

  document.querySelectorAll('.nav button[data-page="Équipe"]').forEach(button => {
    button.addEventListener('click', () => setTimeout(renderTeamModule, 0), true);
  });

  document.addEventListener('change', async event => {
    const select = event.target;
    if (!select.matches('#teamRows select[data-team-user-id]') || currentRole !== 'firm_admin') return;
    select.disabled = true;
    const { error } = await client.rpc('change_firm_member_role', {
      p_firm_id: firmId,
      p_user_id: select.dataset.teamUserId,
      p_role: select.value
    });
    if (error) {
      toast('Modification refusée : ' + String(error.message || error).slice(0, 160));
      await renderTeamModule();
      return;
    }
    toast('Rôle mis à jour et journalisé.');
    await renderTeamModule();
  });

  start().catch(error => {
    $('#transactionsNotice').hidden = false;
    $('#transactionsNotice').textContent = 'Impossible de charger les transactions : ' + String(error.message || error).slice(0, 180) + ' · Vérifiez que les migrations sont appliquées.';
    $('#storageState').textContent = 'Connexion indisponible';
    $('#accountLink').hidden = connected;
    $('#transactionRows').replaceChildren();
    $('#emptyState').style.display = 'block';
    $('#emptyState').textContent = 'Les transactions n’ont pas pu être chargées.';
  });
})();
