import { expect, test } from '@playwright/test'

test.describe.serial('EngageAI Full-Stack E2E', () => {
  test('1. Student registration -> strict nav -> Join CS204A -> Classroom recovery & Teach-Back -> Companion', async ({ page }) => {
    const uniqueEmail = `e2e.student.${Date.now()}@uni.edu`
    await page.goto('/login')

    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByPlaceholder('e.g. Aarav Mehta').fill('E2E Learner')
    await page.getByPlaceholder('you@university.edu').fill(uniqueEmail)
    await page.getByPlaceholder('Enter your password').fill('pass123456')
    await page.getByRole('button', { name: /Create EngageAI account/i }).click()

    await expect(page).toHaveURL(/\/companion/)

    // Strict RBAC nav: Student sees only Home, Companion, Classroom, My Privacy
    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(nav.getByRole('button', { name: 'Companion' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Classroom' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'My Privacy' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Teacher Studio' })).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Admin & Fairness' })).toHaveCount(0)

    // Join CS204A via join code route
    await page.goto('/join/CS204A')
    await expect(page.getByText('Conditional Probability & Bayes Intuition')).toBeVisible()
    await page.getByRole('button', { name: /Open Full Classroom/i }).click()
    await expect(page).toHaveURL(/\/classroom\/lec-cs204-12/)

    // Trigger "I'm Lost" -> open SmartHelpNudge -> Worked Example -> 15s recovery check
    await page.getByRole('button', { name: /I'm Lost/i }).click()
    await page.getByRole('button', { name: 'Worked Example' }).click()
    await page.getByRole('button', { name: /2 \/ 6 \(only green count\)/i }).click()
    await expect(page.getByText(/Recovered!/i)).toBeVisible()

    // Rubric Teach-Back evaluation -> Conceptual feedback
    await page.locator('#teach-back').fill(
      'Only the green marbles stay in the denominator because knowing it is green shrinks the possible outcomes.',
    )
    await page.getByRole('button', { name: 'Evaluate explanation' }).click()
    await expect(page.getByText(/Depth: conceptual/i)).toBeVisible()

    // Companion now reflects live ingested window (NOT empty state)
    await nav.getByRole('button', { name: 'Companion' }).click()
    await expect(page).toHaveURL(/\/companion/)
    await expect(page.getByRole('heading', { name: 'Your learning compass.' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Nothing to infer yet.' })).toHaveCount(0)
  })

  test('2. Teacher demo flow -> Start New Session + QR -> Broadcast 20s Check -> CSV/PDF export', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Teacher', exact: true }).click()
    await expect(page).toHaveURL(/\/teacher/)

    // Teacher nav isolation
    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(nav.getByRole('button', { name: 'Teacher Studio' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Companion' })).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Admin & Fairness' })).toHaveCount(0)

    // Create a new lecture session & verify inline SVG QR renders
    await page.getByRole('button', { name: /Sessions & Reports/i }).click()
    const newTopic = `E2E Bayes Session ${Date.now()}`
    await page.getByPlaceholder('e.g. Bayes Rule & Conditioning').fill(newTopic)
    await page.getByRole('button', { name: /Create Session & Generate QR/i }).click()
    await expect(page.getByRole('img', { name: /QR code for class join code/i })).toBeVisible()

    // Close drawer, broadcast 20s poll, verify zero fake consented support rows leaked onto new session
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('switch', { name: 'Show consented examples' }).click()
    await expect(page.getByText(/No consented examples for this chapter/i)).toBeVisible()
    await page.getByRole('button', { name: /Broadcast 20s Check/i }).click()
    await page.getByRole('button', { name: /Approve & Broadcast/i }).click()
    await expect(page.getByText(/20s check broadcast to Classroom/i)).toBeVisible()

    // Authenticated CSV report download from Report Preview modal
    await page.getByRole('button', { name: /Preview and export class summary as CSV/i }).click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: /Confirm CSV Export/i }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/\.csv$/)
  })

  test('3. Admin demo flow -> Health, persisted LMS config, session revocation 401 & Student RBAC 403', async ({ page, request }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Admin', exact: true }).click()
    await expect(page).toHaveURL(/\/admin/)

    await expect(page.getByRole('heading', { name: 'Admin & Operations' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Server' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Database' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Active User Sessions' })).toBeVisible()

    // Connect LMS and verify persisted state survives full page reload
    await page.getByRole('button', { name: 'Connect LMS' }).click()
    await expect(page.getByText(/Connected · LTI 1.3/i)).toBeVisible()
    await page.reload()
    await expect(page.getByText(/Connected · LTI 1.3/i)).toBeVisible()

    // Verify backend RBAC rejects Student token on Admin & Teacher endpoints with 403
    const loginRes = await request.post('http://127.0.0.1:8000/api/auth/login', {
      data: { email: 'aarav@engageai.edu', is_demo: true },
    })
    expect(loginRes.status()).toBe(200)
    const { access_token, session_id } = (await loginRes.json()) as { access_token: string; session_id: string }

    const adminForbidden = await request.get('http://127.0.0.1:8000/api/admin/sessions', {
      headers: { Authorization: `Bearer ${access_token}` },
    })
    expect(adminForbidden.status()).toBe(403)

    const teacherForbidden = await request.get('http://127.0.0.1:8000/api/dashboard/class/lec-cs204-12', {
      headers: { Authorization: `Bearer ${access_token}` },
    })
    expect(teacherForbidden.status()).toBe(403)

    // Verify Admin sign-out invalidates the Student JWT immediately (401 on protected endpoint)
    const adminLogin = await request.post('http://127.0.0.1:8000/api/auth/login', {
      data: { email: 'neha@engageai.edu', is_demo: true },
    })
    const { access_token: adminToken } = (await adminLogin.json()) as { access_token: string }
    const revokeRes = await request.delete(`http://127.0.0.1:8000/api/admin/sessions/${session_id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(revokeRes.status()).toBe(200)

    const revokedAttempt = await request.get('http://127.0.0.1:8000/api/engagement/stu-aarav', {
      headers: { Authorization: `Bearer ${access_token}` },
    })
    expect(revokedAttempt.status()).toBe(401)
  })
})
