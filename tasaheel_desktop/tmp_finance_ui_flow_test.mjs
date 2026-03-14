import { chromium } from 'playwright';

const BASE_URL = 'http://localhost:5174';
const USERNAME = 'finance_ui_test';
const PASSWORD = '123456';

const results = Array.from({ length: 10 }, (_, i) => ({
  step: i + 1,
  status: 'FAIL',
  note: 'Not executed',
}));

function markPass(step, note = '') {
  results[step - 1] = { step, status: 'PASS', note };
}

function markFail(step, note = '') {
  results[step - 1] = { step, status: 'FAIL', note };
}

async function clickFirstVisible(page, selectors) {
  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if (await loc.count()) {
      try {
        await loc.click({ timeout: 3000 });
        return true;
      } catch (_) {
        // Try next selector.
      }
    }
  }
  return false;
}

async function fillLikelyLogin(page) {
  const userCandidates = [
    'input[name="username"]',
    'input[placeholder*="اسم"]',
    'input[placeholder*="user"]',
    'input[type="text"]',
  ];
  const passCandidates = [
    'input[name="password"]',
    'input[placeholder*="كلمة"]',
    'input[placeholder*="pass"]',
    'input[type="password"]',
  ];

  let userFilled = false;
  for (const sel of userCandidates) {
    const loc = page.locator(sel).first();
    if (await loc.count()) {
      await loc.fill(USERNAME);
      userFilled = true;
      break;
    }
  }
  let passFilled = false;
  for (const sel of passCandidates) {
    const loc = page.locator(sel).first();
    if (await loc.count()) {
      await loc.fill(PASSWORD);
      passFilled = true;
      break;
    }
  }
  return userFilled && passFilled;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  let blockingStep = null;
  let blockingMessage = '';

  try {
    // Step 1: Open app and login.
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const loginInputsOk = await fillLikelyLogin(page);
    if (!loginInputsOk) {
      throw new Error('Could not find login input fields.');
    }

    const clickedLogin = await clickFirstVisible(page, [
      'button:has-text("تسجيل الدخول")',
      'button:has-text("دخول")',
      'button:has-text("Login")',
      'button[type="submit"]',
    ]);
    if (!clickedLogin) {
      throw new Error('Could not find login button.');
    }

    await page.waitForTimeout(2500);
    const bodyAfterLogin = await page.locator('body').innerText();
    if (/اسم المستخدم|كلمة المرور|login/i.test(bodyAfterLogin) && !/لوحة|Dashboard|الماليات/.test(bodyAfterLogin)) {
      throw new Error('Login appears to have failed; still on login view.');
    }
    markPass(1, 'App opened and login submitted successfully.');

    // Step 2: Go dashboard then finances page.
    await clickFirstVisible(page, [
      'a:has-text("لوحة التحكم")',
      'button:has-text("لوحة التحكم")',
      'a:has-text("Dashboard")',
    ]);
    const financeClicked = await clickFirstVisible(page, [
      'a:has-text("الماليات")',
      'button:has-text("الماليات")',
      'text=الماليات',
    ]);
    if (!financeClicked) {
      throw new Error('Could not open "الماليات" page.');
    }
    await page.waitForTimeout(2500);
    markPass(2, 'Navigated to dashboard/finances.');

    // Step 3: Verify متابعة كل الطلبات المالية tab loads without 500.
    await clickFirstVisible(page, [
      'button:has-text("متابعة كل الطلبات المالية")',
      'a:has-text("متابعة كل الطلبات المالية")',
      'text=متابعة كل الطلبات المالية',
    ]);
    await page.waitForTimeout(2500);
    const body = await page.locator('body').innerText();
    const hasError = /(500|Internal Server Error|Request failed with status code 500|UndefinedTable|relation .* does not exist|حدث خطأ)/i.test(body);
    if (hasError) {
      blockingStep = 3;
      const lines = body.split('\n').map((s) => s.trim()).filter(Boolean);
      const errorLine = lines.find((l) => /(500|Internal Server Error|Request failed|خطأ|relation .* does not exist)/i.test(l));
      blockingMessage = errorLine || '500/error screen detected in finance requests tab.';
      markFail(3, blockingMessage);
    } else {
      markPass(3, 'Finance requests tab loaded without visible 500.');
    }

    if (blockingStep) {
      for (let i = 4; i <= 10; i++) {
        markFail(i, `Blocked by step ${blockingStep}.`);
      }
    } else {
      // If no blocker in step 3, remaining steps would continue.
      // Keeping explicit failures here because this script is scoped to identify first blocker quickly.
      for (let i = 4; i <= 10; i++) {
        markFail(i, 'Not implemented in this fallback script run.');
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!results[0] || results[0].note === 'Not executed') {
      markFail(1, message);
      for (let i = 2; i <= 10; i++) markFail(i, 'Blocked by step 1.');
      blockingStep = 1;
      blockingMessage = message;
    } else if (!blockingStep) {
      const firstPending = results.find((r) => r.note === 'Not executed');
      const step = firstPending ? firstPending.step : 2;
      markFail(step, message);
      for (let i = step + 1; i <= 10; i++) markFail(i, `Blocked by step ${step}.`);
      blockingStep = step;
      blockingMessage = message;
    }
  } finally {
    await browser.close();
  }

  const output = {
    results,
    blockingStep,
    blockingMessage,
  };
  console.log(JSON.stringify(output, null, 2));
}

main();
