import json
import re
from playwright.sync_api import TimeoutError as PWTimeoutError
from playwright.sync_api import sync_playwright

BASE_URL = "http://localhost:5174"
USERNAME = "finance_ui_test"
PASSWORD = "123456"


def make_results():
    return [{"step": i, "status": "FAIL", "note": "Not executed"} for i in range(1, 11)]


def pass_step(results, step, note=""):
    results[step - 1] = {"step": step, "status": "PASS", "note": note}


def fail_step(results, step, note=""):
    results[step - 1] = {"step": step, "status": "FAIL", "note": note}


def click_first(page, selectors):
    for sel in selectors:
        loc = page.locator(sel).first
        if loc.count():
            try:
                loc.click(timeout=3000)
                return True
            except Exception:
                pass
    return False


def fill_first(page, selectors, value):
    for sel in selectors:
        loc = page.locator(sel).first
        if loc.count():
            loc.fill(value)
            return True
    return False


def extract_amounts(text):
    nums = re.findall(r"[-+]?\d+(?:\.\d+)?", text or "")
    return [float(n) for n in nums] if nums else []


def around(value, target, tolerance=5):
    return abs(value - target) <= tolerance


def get_details_values(page):
    block_text = page.locator('div:has-text("العميل:"):has-text("السعر:")').first.inner_text()
    m = re.search(r"السعر:\s*([0-9.,]+).*?المدفوع:\s*([0-9.,]+).*?المتبقي:\s*([0-9.,]+)", block_text, re.S)
    if not m:
        return None
    vals = []
    for grp in m.groups():
        vals.append(float(grp.replace(",", "")))
    return vals[0], vals[1], vals[2]


def run():
    results = make_results()
    blocking_step = None
    blocking_message = ""

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        payment_response_codes = []
        expense_response_codes = []

        def on_response(resp):
            url = resp.url or ""
            if "/finance/requests/" in url and "/pay/" in url:
                payment_response_codes.append(resp.status)
            if "/finance/requests/" in url and "/expense/" in url:
                expense_response_codes.append(resp.status)

        page.on("response", on_response)
        try:
            # Step 1: login
            page.goto(BASE_URL, wait_until="domcontentloaded", timeout=30000)
            page.wait_for_selector("#username", timeout=15000)
            page.fill("#username", USERNAME)
            page.fill("#password", PASSWORD)
            page.locator('button[type="submit"]').first.click()
            page.wait_for_url("**/dashboard", timeout=20000)
            pass_step(results, 1, "App opened and login succeeded.")

            # Step 2: dashboard -> finances
            page.goto(f"{BASE_URL}/dashboard", wait_until="domcontentloaded")
            page.goto(f"{BASE_URL}/finances", wait_until="domcontentloaded")
            page.wait_for_selector('h1:has-text("الماليات")', timeout=20000)
            pass_step(results, 2, "Dashboard opened then finances page opened.")

            # Step 3: requests tab loads with no 500
            page.locator('button:has-text("متابعة كل الطلبات المالية")').click(timeout=10000)
            page.wait_for_timeout(2500)
            body = page.locator("body").inner_text()
            if re.search(r"\b500\b|Internal Server Error|Request failed|حدث خطأ", body, re.I):
                lines = [line.strip() for line in body.splitlines() if line.strip()]
                msg = next((l for l in lines if re.search(r"\b500\b|Internal Server Error|Request failed|حدث خطأ", l, re.I)), None)
                raise RuntimeError(msg or "500/error screen detected in requests tab.")
            pass_step(results, 3, "Requests tab loaded without visible 500/error screen.")

            # Step 4: create/update source request from ad campaigns
            page.goto(f"{BASE_URL}/marketing-offers/ad-campaigns", wait_until="domcontentloaded")
            page.wait_for_selector('h1:has-text("نموذج حملات دعائية")', timeout=20000)
            page.fill('input[name="client_name"]', "UI Smoke Client")
            page.fill('input[name="service_price"]', "1500")
            page.fill('input[name="amount_paid"]', "400")
            page.locator('button[type="submit"]').first.click()
            page.wait_for_timeout(2000)
            form_body = page.locator("body").inner_text()
            if "تم الحفظ بنجاح" not in form_body and "تم تحديث البيانات بنجاح" not in form_body:
                raise RuntimeError("Save did not show success message in ad campaigns form.")
            pass_step(results, 4, "Ad campaigns record saved/updated successfully.")

            # Step 5: back to finances -> requests tab
            page.goto(f"{BASE_URL}/finances", wait_until="domcontentloaded")
            page.wait_for_selector('h1:has-text("الماليات")', timeout=20000)
            page.locator('button:has-text("متابعة كل الطلبات المالية")').click(timeout=10000)
            page.wait_for_timeout(2000)
            pass_step(results, 5, "Returned to finances requests tab.")

            # Step 6: search and open details
            page.fill('input[placeholder*="عميل"]', "UI Smoke Client")
            page.locator('form:has(input[placeholder*="عميل"]) button:has-text("بحث")').first.click()
            page.wait_for_timeout(2500)
            page.locator('button:has-text("UI Smoke Client")').first.click(timeout=10000)
            page.wait_for_timeout(1500)
            pass_step(results, 6, "Found UI Smoke Client and opened details.")

            # Step 7: add payment 300
            before_vals = get_details_values(page)
            if not before_vals:
                raise RuntimeError("Could not read details before adding payment.")
            pay_form = page.locator('form:has-text("إضافة سداد جديد")')
            pay_form.locator('input[placeholder="المبلغ"]').fill("300")
            pay_form.locator('button:has-text("تسجيل السداد")').click()
            page.wait_for_timeout(4000)
            payment_body = page.locator("body").inner_text()
            after_vals = get_details_values(page)
            status_texts = page.locator("p").all_inner_texts()
            status_line = next((t.strip() for t in status_texts if re.search(r"فشل إضافة السداد|يرجى إدخال مبلغ سداد صحيح|تم تسجيل السداد بنجاح", t)), "")
            paid_increased = bool(after_vals and around(after_vals[1], before_vals[1] + 300, tolerance=5))
            pay_ok = any(code in (200, 201) for code in payment_response_codes)
            if "تم تسجيل السداد بنجاح" in payment_body or paid_increased or pay_ok:
                pass_step(results, 7, "Payment of 300 added successfully.")
            else:
                raise RuntimeError(status_line or "Payment did not apply and no success message shown.")

            # Step 8: add expense 120 with item
            exp_form = page.locator('form:has-text("إضافة مصروف من أموال الطلب")')
            exp_form.locator('input[placeholder="المبلغ"]').fill("120")
            exp_form.locator('input[placeholder="البند"]').fill("إعلان ممول")
            exp_form.locator('button:has-text("تسجيل المصروف")').click()
            page.wait_for_timeout(4000)
            expense_body = page.locator("body").inner_text()
            expense_line_exists = page.locator('div:has-text("الخط الزمني للحركات") div:has-text("مصروف:")').count() > 0
            status_texts = page.locator("p").all_inner_texts()
            status_line = next((t.strip() for t in status_texts if re.search(r"فشل إضافة المصروف|يرجى إدخال مبلغ مصروف صحيح|يرجى إدخال بند المصروف|تم تسجيل المصروف بنجاح", t)), "")
            exp_ok = any(code in (200, 201) for code in expense_response_codes)
            if "تم تسجيل المصروف بنجاح" in expense_body or expense_line_exists or exp_ok:
                pass_step(results, 8, "Expense of 120 (إعلان ممول) added successfully.")
            else:
                raise RuntimeError(status_line or "Expense did not apply and no success message shown.")

            # Step 9: verify expected values and timeline
            details_vals = get_details_values(page)
            has_payment_line = page.locator('div:has-text("الخط الزمني للحركات") div:has-text("سداد:")').count() > 0
            has_expense_line = page.locator('div:has-text("الخط الزمني للحركات") div:has-text("مصروف:")').count() > 0
            if not details_vals:
                fail_step(results, 9, "Could not parse price/paid/remaining values from details.")
            else:
                price_val, paid_val, remaining_val = details_vals
                if (around(price_val, 1500) and around(paid_val, 700) and around(remaining_val, 800) and has_payment_line and has_expense_line):
                    pass_step(results, 9, f"Values verified (price={price_val}, paid={paid_val}, remaining={remaining_val}) with payment+expense timeline.")
                else:
                    fail_step(
                        results,
                        9,
                        f"Unexpected details. price={price_val}, paid={paid_val}, remaining={remaining_val}, paymentLine={has_payment_line}, expenseLine={has_expense_line}",
                    )

            # Step 10: treasury tab still renders
            page.locator('button:has-text("الخزنة")').click(timeout=10000)
            page.wait_for_selector('h2:has-text("تقرير الخزنة")', timeout=10000)
            treasury_body = page.locator("body").inner_text()
            if re.search(r"\b500\b|Internal Server Error|Request failed|حدث خطأ", treasury_body, re.I):
                raise RuntimeError("Treasury tab shows error/crash text.")
            pass_step(results, 10, "Treasury tab opened and rendered without crash.")

            failed_steps = [r for r in results if r["status"] == "FAIL"]
            if failed_steps:
                blocking_step = failed_steps[0]["step"]
                blocking_message = failed_steps[0]["note"]
            else:
                blocking_step = None
                blocking_message = ""
        except (PWTimeoutError, RuntimeError, Exception) as e:
            message = str(e)
            first_pending = next((r["step"] for r in results if r["note"] == "Not executed"), 1)
            fail_step(results, first_pending, message)
            for i in range(first_pending + 1, 11):
                if results[i - 1]["note"] == "Not executed":
                    fail_step(results, i, f"Blocked by step {first_pending}.")
            blocking_step = first_pending
            blocking_message = message
        finally:
            browser.close()

    print(
        json.dumps(
            {
                "results": results,
                "blockingStep": blocking_step,
                "blockingMessage": blocking_message,
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    run()
