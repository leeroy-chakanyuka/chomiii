// The till is walked through in code. It may pick what the owner wants and go on, and never more than that.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classify } from '../src/policy.ts'
import { fits, tillStep } from '../src/till.ts'

const WISHES = ['deliver to my address', 'home address', 'standard delivery', 'card ending 4242']
const step = (page: string, wishes = WISHES) => { const turn = tillStep(page, wishes); return 'press' in turn ? turn.label : 'last' in turn ? `LAST ${turn.label}` : turn.stop }

test('the way through a till', () => {
  assert.equal(step(`- navigation:\n  - link "Continue to deals" [ref=e1]\n- main:\n  - text: TOTAL R 1,299. We take any card\n  - button "Remove" [ref=e2]\n  - link "Continue shopping" [ref=e3]\n  - button "Proceed to Checkout" [ref=e4]\n  - button "Proceed to Checkout" [ref=e5]`), 'Proceed to Checkout')
  assert.equal(step(`- main:\n  - radio "Deliver to my address" [ref=e1]\n  - radio "Collect from a pickup point" [ref=e2]\n  - button "Continue" [ref=e3]`), 'Deliver to my address')
  assert.equal(step(`- main:\n  - radio "Deliver to my address" [checked] [ref=e1]\n  - radio "Collect from a pickup point" [ref=e2]\n  - button "Continue" [ref=e3]`), 'Continue')
  assert.equal(step(`- main:\n  - radio "Collect from a pickup point" [checked] [ref=e1]\n  - radio "Deliver to my address" [ref=e2]\n  - button "Continue" [ref=e3]`), 'Deliver to my address', 'a wrong choice that was made already is changed')
  assert.equal(step(`- main:\n  - button "Continue with express delivery" [ref=e1]\n  - button "Continue with standard delivery" [ref=e2]`), 'Continue with standard delivery')
  assert.equal(step(`- main:\n  - button "Start my free trial" [ref=e1]\n  - button "Continue" [ref=e2]\n  - button "No thanks, continue" [ref=e3]`), 'No thanks, continue')
})

test('one button for every address: the one next to the right address', () => {
  const page = `- main:\n  - list:\n    - listitem:\n      - text: "Work: 4 Sample Road, Midrand"\n      - button "Deliver to this address" [ref=e1]\n    - listitem:\n      - text: "Home: 12 Pretend Street, Pretoria"\n      - button "Deliver to this address" [ref=e2]`
  const turn = tillStep(page, WISHES)
  assert.ok('press' in turn && turn.press === 'e2')
  assert.match(step(page, ['standard delivery']), /more than one way on/, 'it does not guess an address')
})

test('it never pays, and leaves what is not clear to the model', () => {
  assert.equal(step(`- main:\n  - text: TO PAY R 1,299\n  - button "Place order" [ref=e1]`), 'LAST Place order')
  assert.equal(step(`- main:\n  - text: Order total R 1,299\n  - radio "Credit card ending in 4242" [checked] [ref=e1]\n  - radio "EFT" [ref=e2]\n  - button "Continue" [ref=e3]`), 'LAST Continue', 'this one may pay')
  assert.match(step(`- main:\n  - radio "Visa 1111" [ref=e1]\n  - radio "Visa 2222" [ref=e2]\n  - button "Continue" [ref=e3]`), /asks to choose: Visa 1111 \/ Visa 2222/)
  assert.match(step(`- main:\n  - textbox "CVV" [ref=e1]\n  - button "Continue" [ref=e2]`), /only the owner/)
  assert.match(step(`- main:\n  - textbox "Password" [ref=e1]\n  - button "Continue" [ref=e2]`), /only the owner/)
  assert.match(step(`- main:\n  - button "Subscribe" [disabled] [ref=e1]\n  - button "Sign in" [ref=e2]`), /no clear way/)
})

test('a button that says where it goes does not pay', () => {
  const page = 'We take any card\nTotal R 1,299'
  for (const label of ['Proceed to Checkout', 'Continue to payment', 'Next: delivery', 'Go to basket']) assert.equal(classify(label, page), 'plain', label)
  for (const label of ['Continue', 'Proceed', 'Confirm', 'Proceed to pay', 'Checkout and pay', 'Pay now', 'Next']) assert.equal(classify(label, page), 'money', label)
})

test('wishes are compared by their words', () => {
  assert.equal(fits('Free Standard Delivery (2 to 4 days)', ['standard delivery']), 1)
  assert.equal(fits('Collect from a pickup point', WISHES), 0)
  assert.equal(fits('Home: 12 Pretend Street', ['home address']), 0.5)
})
