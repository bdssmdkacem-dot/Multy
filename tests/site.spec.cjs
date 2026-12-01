const { test, expect } = require('@playwright/test');

test('marketing page loads with working in-page navigation and dashboard links', async ({ page }, testInfo) => {
  await page.goto('./');
  await expect(page).toHaveTitle(/Multy/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('vision');
  await expect(page.locator('body')).toContainText('AU MAROC');
  await expect(page.locator('.dash')).toContainText('DH');
  await page.getByRole('link', { name: /Voir les fonctionnalités/i }).click();
  await expect(page).toHaveURL(/#fonctionnalites$/);
  await expect(page.locator('#fonctionnalites .feature')).toHaveCount(7);
  await expect(page.locator('#fonctionnalites')).toContainText('cabinets comptables');
  await page.getByRole('link', { name: /Ouvrir le tableau de bord/i }).click();
  await expect(page).toHaveURL(/app\.html$/);
  await page.waitForLoadState('load');
  await expect(page.locator('#transactionRows tr')).toHaveCount(6);
  await expect(page.locator('#invoiceMetric')).toContainText('3 740,00 DH');
  if (testInfo.project.name.startsWith('mobile')) {
    await page.locator('#menuToggle').click();
    await expect(page.locator('#sidebar')).toHaveClass(/open/);
  }
  await page.locator('.nav [data-page="Facturation"]').click();
  await expect(page).toHaveURL(/facturation\.html$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Facturation');
});

test('marketing navigation opens and closes accessibly on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  const toggle = page.locator('#marketingMenuToggle');
  const nav = page.locator('#marketingNav');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-controls', 'marketingNav');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(nav).not.toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Fonctionnalités' }).click();
  await expect(page).toHaveURL(/#fonctionnalites$/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(nav).not.toBeVisible();
});

test('marketing page has no horizontal overflow', async ({ page }) => {
  await page.goto('./');
  const metrics = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(metrics.content).toBeLessThanOrEqual(metrics.viewport);
});

test('dashboard search filters rows and shows an empty state', async ({ page }) => {
  await page.goto('./app.html');
  const rows = page.locator('#transactionRows tr');
  await expect(rows).toHaveCount(6);
  await page.locator('#search').fill('Notion');
  await expect(page.locator('#transactionRows tr:visible')).toHaveCount(1);
  await expect(page.locator('#transactionRows tr:visible').first()).toContainText('Notion Labs');
  await page.locator('#search').fill('no-such-transaction');
  await expect(page.locator('#emptyState')).toBeVisible();
  await expect(page.locator('#transactionRows tr:visible')).toHaveCount(0);
});

test('dashboard period control updates demo figures', async ({ page }) => {
  await page.goto('./app.html');
  await page.locator('#period').selectOption('quarter');
  await expect(page.locator('#incomeMetric')).toContainText('52 780,00');
  await expect(page.locator('#toast')).toContainText('Période mise à jour');
});

test('dashboard can add a validated demo transaction', async ({ page }) => {
  await page.goto('./app.html');
  let dialogCount = 0;
  page.on('dialog', async dialog => {
    dialogCount += 1;
    await dialog.accept(dialogCount === 1 ? 'Browser test vendor' : '125,50');
  });
  await page.locator('#newBtn').click();
  await expect(page.locator('#transactionRows tr')).toHaveCount(7);
  await expect(page.locator('#transactionRows tr').first()).toContainText('Browser test vendor');
  expect(dialogCount).toBe(2);
});

test('authenticated transactions replace demo rows and persist signed MAD entries', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route => route.fulfill({
    contentType: 'application/javascript',
    body: `(() => {
      const firmId = '22222222-2222-4222-8222-222222222222';
      const companyId = '33333333-3333-4333-8333-333333333333';
      window.__txs = [{ id: '44444444-4444-4444-8444-444444444444', company_id: companyId,
        description: 'Opening entry', amount: 250, currency: 'MAD', category: 'Prestations', occurred_on: '2026-10-10' }];
      const client = { auth: { getSession: async () => ({ data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } }, error: null }), signOut: async () => ({ error: null }) },
        from(table) {
          const query = { filters: {}, select() { return this; }, limit() { return this; }, order() { return this; },
            eq(key, value) { this.filters[key] = value; return this; },
            insert(row) { window.__txs.unshift({ ...row, id: crypto.randomUUID() }); return Promise.resolve({ error: null }); },
            then(resolve) {
              const data = table === 'firm_members' ? [{ firm_id: firmId, role: 'firm_admin' }]
                : table === 'companies' ? [{ id: companyId, name: 'Atelier test' }]
                : window.__txs.filter(transaction => transaction.company_id === this.filters.company_id);
              resolve({ data, error: null });
            } };
          return query;
        } };
      window.supabase = { createClient: () => client };
    })();`
  }));
  await page.goto('./app.html');
  await expect(page.locator('#storageState')).toContainText('Transactions sauvegardées dans Supabase');
  await expect(page.locator('#transactionsNotice')).toContainText('autres modules restent des exemples');
  await expect(page.locator('#transactionRows tr')).toHaveCount(1);
  await expect(page.locator('#transactionRows tr').first()).toContainText('Opening entry');
  await expect(page.locator('#transactionRows tr').first()).not.toContainText('Studio Pixel');
  const prompts = ['Cloud hosting', '-74,90', 'Informatique'];
  page.on('dialog', dialog => dialog.accept(prompts.shift()));
  await page.locator('#newBtn').click();
  await expect(page.locator('#transactionRows tr')).toHaveCount(2);
  await expect(page.locator('#transactionRows tr').first()).toContainText('Cloud hosting');
  await expect(page.locator('#transactionRows tr').first()).toContainText('−74,90 DH');
  await expect(page.locator('#transactionRows tr').first()).toContainText('Informatique');
});

test('team directory loads firm members and admins can change another member role', async ({ page }, testInfo) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route => route.fulfill({
    contentType: 'application/javascript',
    body: `(() => {
      const firmId = '22222222-2222-4222-8222-222222222222';
      const adminId = '11111111-1111-4111-8111-111111111111';
      const memberId = '33333333-3333-4333-8333-333333333333';
      const members = [
        { firm_id: firmId, user_id: adminId, role: 'firm_admin', created_at: '2026-10-01T00:00:00Z' },
        { firm_id: firmId, user_id: memberId, role: 'read_only', created_at: '2026-10-02T00:00:00Z' }
      ];
      window.__roleChanges = [];
      window.__invites = [];
      const client = {
        auth: { getSession: async () => ({ data: { session: { user: { id: adminId } } }, error: null }), signOut: async () => ({ error: null }) },
        rpc: async (_name, args) => { window.__roleChanges.push(args); members[1].role = args.p_role; return { error: null }; },
        functions: { invoke: async (name, options) => { window.__invites.push({ name, body: options.body }); return { data: { member_id: '55555555-5555-4555-8555-555555555555' }, error: null }; } },
        from(table) {
          const query = { filters: {}, ids: [], select() { return this; }, order() { return this; }, limit() { return this; },
            eq(key, value) { this.filters[key] = value; return this; },
            in(_key, value) { this.ids = value; return this; },
            then(resolve) {
              const data = table === 'firm_members' ? (this.filters.firm_id ? members : [members[0]])
                : table === 'companies' ? [{ id: '44444444-4444-4444-8444-444444444444', name: 'Atelier test' }]
                : table === 'profiles' ? [{ id: adminId, display_name: 'Admin Test' }, { id: memberId, display_name: 'Membre Test' }].filter(row => this.ids.includes(row.id))
                : [];
              resolve({ data, error: null });
            }
          };
          return query;
        }
      };
      window.supabase = { createClient: () => client };
    })();`
  }));
  await page.goto('./app.html');
  if (testInfo.project.name.startsWith('mobile')) await page.locator('#menuToggle').click();
  await page.locator('.nav button[data-page="Équipe"]').click();
  await expect(page.locator('#teamRows')).toContainText('Admin Test');
  await expect(page.locator('#teamRows')).toContainText('Membre Test');
  await expect(page.locator('#showInviteForm')).toBeEnabled();
  const role = page.locator('#teamRows select[data-team-user-id]');
  await role.selectOption('accountant');
  await expect.poll(() => page.evaluate(() => window.__roleChanges.length)).toBe(1);
  await expect(role).toHaveValue('accountant');
  await page.locator('#showInviteForm').click();
  await page.locator('#inviteDisplayName').fill('Nouveau membre');
  await page.locator('#inviteEmail').fill('nouveau@example.test');
  await page.locator('#inviteRole').selectOption('read_only');
  await page.locator('#sendInvite').click();
  await expect.poll(() => page.evaluate(() => window.__invites.length)).toBe(1);
  expect(await page.evaluate(() => window.__invites[0])).toMatchObject({
    name: 'invite-firm-member',
    body: { firm_id: '22222222-2222-4222-8222-222222222222', email: 'nouveau@example.test', display_name: 'Nouveau membre', role: 'read_only' }
  });
});

test('authenticated expenses load only the active company and persist expense and status changes', async ({ page }, testInfo) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route => route.fulfill({
    contentType: 'application/javascript',
    body: `(() => {
      const firmId = '22222222-2222-4222-8222-222222222222';
      const companyId = '33333333-3333-4333-8333-333333333333';
      const secondCompanyId = '66666666-6666-4666-8666-666666666666';
      window.__expenses = [{ id: '44444444-4444-4444-8444-444444444444', company_id: companyId,
        supplier: 'Existing Vendor', description: 'Office supplies', amount: 45.5, currency: 'MAD',
        category: 'Locaux', spent_on: '2026-12-01', status: 'review' },
        { id: '77777777-7777-4777-8777-777777777777', company_id: secondCompanyId,
          supplier: 'Second Company Vendor', description: 'Separate company record', amount: 80, currency: 'MAD',
          category: 'Divers', spent_on: '2026-12-01', status: 'paid' }];
      const client = { auth: { getSession: async () => ({ data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } }, error: null }) },
        from(table) {
          const query = { filters: {}, select() { return this; }, limit() { return this; }, order() { return this; },
            eq(key, value) { this.filters[key] = value; return this; },
            insert(row) { window.__expenseInsert = row; window.__expenses.unshift({ ...row, id: '55555555-5555-4555-8555-555555555555' }); return Promise.resolve({ error: null }); },
            update(values) { this.values = values; return this; },
            then(resolve) {
              if (table === 'expenses' && this.values) {
                const expense = window.__expenses.find(item => item.id === this.filters.id && item.company_id === this.filters.company_id);
                if (expense) Object.assign(expense, this.values);
                resolve({ data: expense ? [expense] : [], error: null });
                return;
              }
              const data = table === 'firm_members' ? [{ firm_id: firmId, role: 'firm_admin' }]
                : table === 'companies' ? [
                  { id: companyId, name: 'Atelier test', firm_id: firmId, created_at: '2026-01-01T00:00:00Z' },
                  { id: secondCompanyId, name: 'Boutique test', firm_id: firmId, created_at: '2026-02-01T00:00:00Z' }
                ]
                : table === 'transactions' ? []
                : window.__expenses.filter(expense => expense.company_id === this.filters.company_id);
              resolve({ data, error: null });
            } };
          return query;
        } };
      window.supabase = { createClient: () => client };
    })();`
  }));
  await page.goto('./app.html');
  if (testInfo.project.name === 'mobile-chromium') await page.locator('#menuToggle').click();
  await page.locator('.nav button[data-page="Dépenses"]').click();
  await expect(page.locator('#expensesNotice')).toContainText('Dépenses enregistrées dans Supabase');
  await expect(page.locator('#moduleRows tr')).toHaveCount(1);
  await expect(page.locator('#moduleRows')).toContainText('Existing Vendor');
  await expect(page.locator('#moduleRows')).not.toContainText('Notion Labs');
  await expect(page.locator('#expensesEmpty')).toBeHidden();
  await page.locator('#expenseCompanySelect').selectOption('66666666-6666-4666-8666-666666666666');
  await expect(page.locator('#moduleRows')).toContainText('Second Company Vendor');
  await expect(page.locator('#moduleRows')).not.toContainText('Existing Vendor');
  await page.locator('#expenseCompanySelect').selectOption('33333333-3333-4333-8333-333333333333');
  await expect(page.locator('#moduleRows')).toContainText('Existing Vendor');

  await page.locator('#addExpense').click();
  await expect(page.locator('#expenseForm')).toBeVisible();
  await page.locator('#expenseSupplier').fill('Cloud Supplier');
  await page.locator('#expenseDescription').fill('Monthly hosting');
  await page.locator('#expenseCategory').fill('Informatique');
  await page.locator('#expenseAmount').fill('74.90');
  await page.locator('#expenseDate').fill('2026-12-01');
  await page.locator('#expenseStatus').selectOption('pending');
  await page.locator('#expenseForm button[type="submit"]').click();
  await expect(page.locator('#moduleRows tr')).toHaveCount(2);
  await expect(page.locator('#moduleRows tr').first()).toContainText('Cloud Supplier');
  const inserted = await page.evaluate(() => window.__expenseInsert);
  expect(inserted.company_id).toBe('33333333-3333-4333-8333-333333333333');
  expect(inserted.amount).toBe(74.9);
  expect(inserted.currency).toBe('MAD');

  await page.locator('select[data-expense-status]').first().selectOption('paid');
  await expect(page.locator('#moduleRows select[data-expense-status]').first()).toHaveValue('paid');
  const saved = await page.evaluate(() => window.__expenses.find(item => item.id === '55555555-5555-4555-8555-555555555555'));
  expect(saved.status).toBe('paid');
});

test('dashboard exports filtered transactions to CSV', async ({ page }) => {
  await page.goto('./app.html');
  await page.locator('#search').fill('Notion');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('multy-transactions.csv');
});

test('mobile dashboard menu opens and closes after navigation', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile'), 'Phone-specific menu check');
  await page.goto('./app.html');
  const toggle = page.locator('#menuToggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator('#sidebar')).toHaveClass(/open/);
  await page.locator('.nav button[data-page="Transactions"]').click();
  await expect(page.locator('#crumb')).toHaveText('Transactions');
  await expect(page.locator('#sidebar')).not.toHaveClass(/open/);
});

test('dashboard has no horizontal page overflow', async ({ page }) => {
  await page.goto('./app.html');
  const metrics = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(metrics.content).toBeLessThanOrEqual(metrics.viewport);
});

test('Moroccan demo uses dirhams and clearly discloses demo status', async ({ page }) => {
  await page.goto('./app.html');
  await expect(page.locator('body')).toContainText('Montants fictifs en DH');
  await expect(page.locator('body')).not.toContainText('€');
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('Fournisseur');
    await dialog.dismiss();
  });
  await page.locator('#newBtn').click();
});

test('accountant workspace lists and filters client companies', async ({ page }, testInfo) => {
  await page.goto('./app.html');
  if (testInfo.project.name.startsWith('mobile')) await page.locator('#menuToggle').click();
  await page.locator('.nav button[data-page="Entreprises clientes"]').click();
  await expect(page.locator('#accountantWorkspace')).toHaveClass(/active/);
  await expect(page.locator('#companyList .company-row:visible')).toHaveCount(3);
  await page.locator('#companyList .company-row[data-company="atlas"]').click();
  await expect(page.locator('#companyList .company-row[data-company="atlas"]')).toHaveClass(/selected/);
  await expect(page.locator('#companyList .company-row[data-company="atelier"]')).not.toHaveClass(/selected/);
  await expect(page.locator('#companyDetailName')).toHaveText('Atlas Distribution');
  await expect(page.locator('#companyDocs')).toHaveText('2');
  await page.locator('#companySearch').fill('Argan');
  await expect(page.locator('#companyList .company-row:visible')).toHaveCount(1);
  await expect(page.locator('#companyList .company-row:visible').first()).toContainText('Argan & Vie');
});

test('accountant can add a temporary demo company without registration', async ({ page }, testInfo) => {
  await page.goto('./app.html');
  if (testInfo.project.name.startsWith('mobile')) await page.locator('#menuToggle').click();
  await page.locator('.nav button[data-page="Entreprises clientes"]').click();
  page.once('dialog', dialog => dialog.accept('Test Fiduciaire'));
  await page.locator('#addCompanyBtn').click();
  await expect(page.locator('#companyList .company-row')).toHaveCount(4);
  await expect(page.locator('#companyDetailName')).toHaveText('Test Fiduciaire');
  await expect(page.locator('#companyDetailNote')).toContainText('temporairement');
});

test('accountant can review demo documents and filter by status', async ({ page }, testInfo) => {
  await page.goto('./app.html');
  if (testInfo.project.name.startsWith('mobile')) await page.locator('#menuToggle').click();
  await page.locator('.nav button[data-page="Entreprises clientes"]').click();
  await page.locator('#companyList .company-row[data-company="atlas"]').click();
  await page.locator('#reviewCompanyBtn').click();
  await expect(page.locator('#documentReview')).toHaveClass(/active/);
  await expect(page.locator('#documentList .document-row')).toHaveCount(3);
  await page.locator('#documentList .document-row[data-document-id="at-1"] button[data-doc-action="valid"]').click();
  await expect(page.locator('#documentList .document-row[data-document-id="at-1"] .document-status')).toHaveText('Validé');
  await expect(page.locator('#companyDocs')).toHaveText('1');
  await page.locator('#documentFilter').selectOption('review');
  await expect(page.locator('#documentList .document-row')).toHaveCount(1);
  await expect(page.locator('#documentList .document-row').first()).toContainText('Justificatif de paiement');
});

test('account page exposes signup/login modes and has public Supabase configuration', async ({ page }) => {
  await page.goto('./auth.html');
  await expect(page).toHaveTitle(/Compte Multy/);
  await expect(page.getByRole('heading', { name: 'Créer votre compte' })).toBeVisible();
  await expect(page.locator('#firmName')).toBeVisible();
  await page.locator('#loginTab').click();
  await expect(page.getByRole('heading', { name: 'Bon retour' })).toBeVisible();
  await expect(page.locator('#firmName')).toBeHidden();
  const config = await page.evaluate(() => window.MULTY_SUPABASE_CONFIG);
  expect(config.url).toBe('https://abxapmbiuijaybwddvrw.supabase.co');
  expect(config.publishableKey).toMatch(/^sb_publishable_/);
  expect(config.publishableKey).not.toContain('sb_secret');
});

test('confirmed signup creates its first firm from the account metadata', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route => route.fulfill({
    contentType: 'application/javascript',
    body: `(() => {
      const user = { id: '11111111-1111-4111-8111-111111111111', user_metadata: { display_name: 'Test Account', firm_name: 'Cabinet Atlas' } };
      window.__firmProvisioning = [];
      const client = {
        auth: { getSession: async () => ({ data: { session: { user } }, error: null }) },
        from() {
          const query = { select() { return this; }, limit() { return this; }, then(resolve) { resolve({ data: [], error: null }); } };
          return query;
        },
        async rpc(name, args) { window.__firmProvisioning.push({ name, args }); return { data: '22222222-2222-4222-8222-222222222222', error: null }; }
      };
      window.supabase = { createClient: () => client };
    })();`
  }));
  await page.goto('./auth.html');
  await expect(page.locator('#message')).toContainText('Votre espace professionnel a été créé');
  await expect.poll(() => page.evaluate(() => window.__firmProvisioning)).toEqual([{
    name: 'create_initial_firm', args: { p_name: 'Cabinet Atlas' }
  }]);
});

test('account recovery sends an email with the recovery callback URL', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route => route.fulfill({
    contentType: 'application/javascript',
    body: `(() => {
      window.__recoveryRequest = null;
      const client = { auth: { getSession: async () => ({ data: { session: null }, error: null }),
        resetPasswordForEmail: async (email, options) => { window.__recoveryRequest = { email, options }; return { error: null }; } } };
      window.supabase = { createClient: () => client };
    })();`
  }));
  await page.goto('./auth.html');
  await page.locator('#loginTab').click();
  await page.locator('#forgotPassword').click();
  await page.locator('#resetEmail').fill('owner@example.test');
  await page.locator('#sendReset').click();
  await expect(page.locator('#message')).toContainText('un lien de récupération va être envoyé');
  expect(await page.evaluate(() => window.__recoveryRequest)).toMatchObject({
    email: 'owner@example.test',
    options: { redirectTo: expect.stringContaining('/auth.html?mode=recovery') }
  });
});

test('recovery callback updates the password and returns to login', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route => route.fulfill({
    contentType: 'application/javascript',
    body: `(() => {
      window.__passwordUpdate = null;
      const client = { auth: { getSession: async () => ({ data: { session: { user: { email: 'owner@example.test' } } }, error: null }),
        updateUser: async input => { window.__passwordUpdate = input; return { error: null }; }, signOut: async () => ({ error: null }) } };
      window.supabase = { createClient: () => client };
    })();`
  }));
  await page.goto('./auth.html?mode=recovery');
  await expect(page.locator('#passwordRecovery')).toBeVisible();
  await page.locator('#newPassword').fill('a-new-test-password');
  await page.locator('#savePassword').click();
  await expect(page.locator('#message')).toContainText('Mot de passe mis à jour');
  await expect(page.locator('#formTitle')).toHaveText('Bon retour');
  expect(await page.evaluate(() => window.__passwordUpdate)).toEqual({ password: 'a-new-test-password' });
  await expect(page.locator('#email')).toHaveValue('owner@example.test');
});

test('billing calculates totals and saves a local invoice draft', async ({ page }) => {
  await page.goto('./facturation.html');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  await expect(page.locator('#vatRate')).toHaveValue('');
  await expect(page.locator('#totalVat')).toHaveText('À renseigner');
  await expect(page.locator('#totalTtc')).toHaveText('À renseigner');
  await page.locator('#clientName').fill('Client test');
  await page.locator('.line-description').fill('Conseil');
  await page.locator('.line-quantity').fill('2');
  await page.locator('.line-unit').fill('100');
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(page.locator('#invoiceRows tr')).toHaveCount(4);
  await expect.poll(() => page.locator('#vatRate').evaluate(input => input.validity.valueMissing)).toBe(true);
  await page.locator('#vatRate').fill('20');
  await expect(page.locator('#totalHt')).toContainText('200');
  await expect(page.locator('#totalVat')).toContainText('40');
  await expect(page.locator('#totalTtc')).toContainText('240');
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(page.locator('#invoiceRows tr')).toHaveCount(5);
  await expect(page.locator('#invoiceRows tr').first()).toContainText('Client test');
  await expect(page.locator('#invoiceRows tr').first()).toContainText('240');
  await expect(page.locator('#invoiceRows tr').first()).toContainText('Brouillon');
  await page.reload();
  await expect(page.locator('#invoiceRows tr')).toHaveCount(5);
  await expect(page.locator('#invoiceRows tr').first()).toContainText('Client test');
});

test('authenticated billing saves and reloads a tenant draft through Supabase', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route => route.fulfill({
    contentType: 'application/javascript',
    body: `(() => {
      const userId = '11111111-1111-4111-8111-111111111111';
      const firmId = '22222222-2222-4222-8222-222222222222';
      const companyId = '33333333-3333-4333-8333-333333333333';
      const client = { auth: { getSession: async () => ({ data: { session: { user: { id: userId } } }, error: null }) },
        from(table) {
          const query = { filters: {}, select() { return this; }, limit() { return this; }, order() { return this; },
            eq(key, value) { this.filters[key] = value; return this; },
            then(resolve) {
              const data = table === 'firm_members' ? [{ firm_id: firmId, role: 'firm_admin' }]
                : table === 'companies' ? [{ id: companyId, name: 'Atelier test' }]
                : window.__savedInvoices.filter(invoice => invoice.company_id === this.filters.company_id);
              resolve({ data, error: null });
            } };
          return query;
        },
        async rpc(name, args) {
          if (name !== 'save_invoice_draft') return { data: companyId, error: null };
          const id = args.p_invoice_id || '44444444-4444-4444-8444-444444444444';
          const row = { id, company_id: args.p_company_id, client_id: '55555555-5555-4555-8555-555555555555',
            issue_date: args.p_issue_date, due_date: args.p_due_date, status: 'draft', note: args.p_note,
            clients: { name: args.p_client_name, tax_identifier: args.p_tax_identifier },
            invoice_items: args.p_items.map(line => ({ description: line.description, quantity: line.quantity,
              unit_price: line.unit_price, vat_rate: args.p_vat_rate })) };
          window.__savedInvoices = [row, ...window.__savedInvoices.filter(invoice => invoice.id !== id)];
          return { data: id, error: null };
        } };
      window.__savedInvoices = [];
      window.supabase = { createClient: () => client };
    })();`
  }));
  await page.goto('./facturation.html');
  await expect(page.locator('#storageState')).toContainText('Données synchronisées');
  await expect(page.locator('#accountLink')).toBeHidden();
  await expect(page.locator('#invoiceRows tr')).toHaveCount(0);
  await page.locator('#newInvoice').click();
  await page.locator('#clientName').fill('Client persistant');
  await page.locator('.line-description').fill('Conseil');
  await page.locator('.line-quantity').fill('2');
  await page.locator('.line-unit').fill('100');
  await page.locator('#vatRate').fill('20');
  await page.locator('#invoiceForm [type="submit"]').click();
  await expect(page.locator('#invoiceRows tr')).toHaveCount(1);
  await expect(page.locator('#invoiceRows tr').first()).toContainText('Client persistant');
  await expect(page.locator('#invoiceRows tr').first()).toContainText('240,00 DH');
  await expect(page.locator('#toast')).toContainText('enregistré dans Supabase');
});

test('billing filters and searches the invoice list', async ({ page }) => {
  await page.goto('./facturation.html');
  await page.getByRole('tab', { name: 'Payées' }).click();
  await expect(page.locator('#invoiceRows tr')).toHaveCount(1);
  await expect(page.locator('#invoiceRows tr').first()).toContainText('Maison Créative');
  await page.locator('#invoiceSearch').fill('absent');
  await expect(page.locator('#emptyInvoices')).toBeVisible();
});

test('billing page fits the mobile viewport', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile'), 'Phone-specific layout check');
  await page.goto('./facturation.html');
  const metrics = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
  expect(metrics.content).toBeLessThanOrEqual(metrics.viewport);
});

test('pilotage navigation opens each local demo module', async ({ page }, testInfo) => {
  await page.goto('./app.html');
  const modules = [
    ['Transactions', 'Entrées du mois'],
    ['Dépenses', 'Total du mois'],
    ['Trésorerie', 'Comptes de trésorerie'],
    ['Comptabilité', 'Pré-comptabilité indicative'],
    ['Rapports', 'Chiffre d’affaires HT'],
    ['Équipe', 'Membres de l’espace']
  ];

  for (const [name, content] of modules) {
    if (testInfo.project.name.startsWith('mobile')) await page.locator('#menuToggle').click();
    await page.locator('.nav button[data-page="' + name + '"]').click();
    await expect(page.locator('#pageTitle')).toContainText(name);
    await expect(page.locator('#modulePage')).toHaveClass(/active/);
    await expect(page.locator('#modulePage')).toContainText(content);
  }
});
