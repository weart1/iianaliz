import type { Raw } from './path';

/** Учебный общий анализ: реклама и страница вымышленного бренда. Ответ написан заранее, остальное считает тот же код, что и в обычном анализе. */
export const DEMO_PATH: { title: string; url: string; raw: Raw } = {
  title: 'Nord Coffee: ad and landing page', url: 'https://demo.iianaliz.local/landing.html',
  raw: {
    summary: 'The ad promises fresh beans every month. The page opens with a pop-up and a slogan, and neither mentions beans or a subscription.',
    fix_first: 'page', fix_first_why: 'Two lines on the first screen repair most of the path. The ad can follow after that.',
    links: {
      promise: { value: 2, ad_says: 'Fresh coffee beans every month, roasted the day we ship', page_says: 'A world where every morning begins differently', why: 'Both talk about mornings, but the one concrete promise is gone from the first screen.' },
      offer: { value: 2, ad_says: 'Coffee every month', page_says: '', why: 'The first screen does not say that this is a subscription, and there is no price.' },
      person: { value: 3, ad_says: 'A tired person at a work desk', page_says: 'Someone who loves craft and detail', why: 'The ad calls people who need coffee to work. The page talks to connoisseurs.' },
      proof: { value: 3, ad_says: 'Roasted the day we ship', page_says: 'We roast the beans on the day we ship', why: 'The page confirms it, but in the middle of a long paragraph most people will not read.' },
      step: { value: 1, ad_says: 'Learn more at Nord Coffee', page_says: 'Join our newsletter!', why: 'People clicked to see coffee and the first thing they get is a request for their email.' },
      tone: { value: 3, ad_says: 'Short and calm', page_says: 'Solemn and abstract', why: 'The language is the same, but the page sounds like another company wrote it.' },
      look: { value: 2, ad_says: 'Light photo, gray and blue', page_says: 'Dark brown, a drawn bag', why: 'Nothing but the name tells people they are in the right place.' }
    },
    page_audience: { who: 'People who already know coffee and enjoy the ritual', ages: { a18: 0, a25: 1, a35: 2, a45: 3, a55: 2, a65: 1 }, age_why: 'Long, solemn sentences and a serif font feel older than the ad.', gender: 'both', gender_why: 'Nothing on the first screen points to women or men.', spend_from: 'upper_middle', spend_to: 'high', spend_why: 'Words like “craft” and “true taste” promise an expensive product, and no price corrects that.' },
    audience_gap: 'The ad brings people in the middle of their career who want an easy morning. The page greets older coffee lovers with more to spend.',
    journey: [
      { stage: 'ad', thought: 'That is me in the morning. Is this coffee? Looks like it.', risk: 'some' }, { stage: 'click', thought: 'Now I will see the beans, what they cost and how the delivery works.', risk: 'none' },
      { stage: 'first_screen', thought: 'A newsletter? I have not even seen the coffee yet. And what is this slogan about?', risk: 'high' }, { stage: 'next_step', thought: 'I see the bags further down, but still no price, and a form with seven fields.', risk: 'high' }
    ],
    page_fixes: [
      { element: '', ad_says: 'Fresh coffee beans every month, roasted the day we ship', certainty: 'inference', level: 'high', title: 'The first screen drops the promise from the ad', quote: 'A world where every morning begins differently', new_text: 'Better mornings start with coffee roasted the day we ship', why: 'People compare the first line with what they have just clicked. The same words tell them they are in the right place.' },
      { element: '', ad_says: 'Fresh coffee beans every month', certainty: 'inference', level: 'medium', title: 'The page does not say that this is a monthly subscription', quote: 'We believe that true taste is born from attention to detail and love for the craft.', new_text: 'Fresh coffee beans at your door every month. Pause the subscription at any time.', why: 'The ad promised beans every month. If people find out about the subscription at checkout, they feel tricked.' }
    ],
    ad_fixes: [{ title: 'The ad and the page look like two different brands', part: 'Logo', box: { frame: 0, x: 60, y: 50, w: 275, h: 74 }, missing: false, now: 'A small brown dot is the only thing the ad shares with the page', todo: 'Use the page’s dark brown and the same drawing of the bag next to the name.', new_text: '', why: 'People decide whether they are in the right place before they read. A shared color and object tell them faster than words.', level: 'medium', certainty: 'hypothesis' }],
    copy: {
      issues: ['“Learn more” promises a story, and the page sells a subscription.', 'It does not mention the one fact the page can prove: roasted the day you ship.', '“Start your day right” does not appear anywhere on the page.'],
      better: { angle: 'Your text, fixed', headline: 'Roasted the day we ship', text: 'Fresh coffee beans at your door every month. Roasted the day we ship, and you can pause at any time.', button: 'Shop now', why: 'Every claim here is confirmed on the page, so nobody is surprised after the click.' },
      options: [
        { angle: 'The problem', headline: 'Fresh beans every month', text: 'Third cup and still not awake? Maybe the beans are old. Ours are roasted the day we ship.', button: 'Shop now', why: 'Matches the tired person in the picture and leads to the promise on the page.' },
        { angle: 'Less risk', headline: 'Pause at any time', text: 'A coffee subscription you control: fresh beans every month, and you can pause at any time.', button: 'Subscribe', why: 'The page already promises this, but the ad never says it. It removes the main fear of subscriptions.' },
        { angle: 'Taste', headline: 'Find your coffee', text: 'Nuts and chocolate, or something brighter? Choose your beans, and we roast them the day we ship.', button: 'Learn more', why: 'Leads straight to “Find your taste” on the page.' }
      ]
    }
  }
};
