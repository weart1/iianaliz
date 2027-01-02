import type { Raw } from './creative';
import type { CreativeInput } from './types';

/** Учебный креатив вымышленного бренда. Ответ Claude здесь написан заранее, остальное считает тот же код, что и в обычном анализе. */
export const DEMO_CREATIVE: { title: string; file: string; input: CreativeInput; raw: Raw } = {
  title: 'Nord Coffee ad', file: 'public/demo/creative.webp',
  input: { spot: 'feed', video: false, text: 'Start your day right. Learn more at Nord Coffee.', frames: [{ w: 1080, h: 1350 }] },
  raw: {
    seen: 'A tired woman at a laptop, then the headline above her.', message: 'Something will improve my morning, but it is not clear what.',
    texts: [
      { text: 'Nord Coffee', role: 'logo', lines: 1, box: { frame: 0, x: 72, y: 65, w: 245, h: 44 } },
      { text: 'Better mornings start here', role: 'headline', lines: 2, box: { frame: 0, x: 72, y: 150, w: 750, h: 210 } },
      { text: 'Fresh coffee beans every month, roasted the day we ship', role: 'body', lines: 1, box: { frame: 0, x: 72, y: 1259, w: 681, h: 30 } }
    ],
    marks: {
      attention: { value: 3, why: 'A face and a large headline help, but an office scene looks like many other ads.' }, clarity: { value: 2, why: 'The headline could sell a mattress, an app or a lamp.' },
      product: { value: 1, why: 'There is no coffee in the picture: no cup, no beans, no bag.' }, reason: { value: 3, why: '“Roasted the day we ship” is a strong reason, but it is hidden in small print.' },
      trust: { value: 3, why: 'The scene looks real, and there is nothing that sounds too good to be true.' }, action: { value: 2, why: 'There is no button and no word about what to do next.' }
    },
    audience: {
      who: 'Office and remote workers who feel tired in the morning', ages: { a18: 1, a25: 2, a35: 3, a45: 2, a55: 1, a65: 0 }, age_why: 'A work desk, a laptop and a calm grown-up tone speak to people in the middle of their career.',
      gender: 'more_women', gender_why: 'The ad shows one person, and women are more likely to see themselves in that role. The words speak to everyone.',
      spend_from: 'middle', spend_to: 'upper_middle', spend_why: 'A tidy office, a new laptop and quiet colors look like a product above the cheapest shelf. No price is shown.',
      interests: ['Remote work', 'Productivity', 'Home coffee', 'Morning routines'], not_for: 'Coffee lovers who choose beans by taste: they see nothing about the coffee itself.'
    },
    match: { level: 'partly', why: 'People who work from home will see themselves here, but nothing says it is for those who drink 2–3 cups a day.' }, limited_category: 'none',
    copy: {
      issues: ['“Start your day right” could be about anything: a gym, an app or a mattress.', 'It does not say that you sell coffee beans by subscription.', 'The reason to choose you, roasted the day you ship, is missing.'],
      better: { angle: 'Your text, fixed', headline: 'Roasted the day we ship', text: 'Fresh coffee beans every month, roasted the day we ship. For mornings that start at your desk.', button: 'Shop now', why: 'Names the product in the first line and gives the reason to choose it. Your first sentence said neither.' },
      options: [
        { angle: 'The problem', headline: 'Fresh beans every month', text: 'Third cup and still not awake? Maybe the beans are old. Ours are roasted the day we ship.', button: 'Learn more', why: 'Speaks to people who already drink a lot of coffee at home.' },
        { angle: 'Proof', headline: 'Roasted the day we ship', text: 'Every bag is roasted the day we ship it. Fresh coffee beans every month.', button: 'Shop now', why: 'For people who compare beans: one clear fact and no big words.' },
        { angle: 'The price', headline: 'Coffee from $24 a month', text: 'Good coffee at home for $24 a month. Fresh beans, roasted the day we ship.', button: 'Subscribe', why: 'The price is a small part of your buyers’ income, so it helps to say it openly.' }
      ]
    },
    advice: [
      { title: 'There is no coffee in a coffee ad', part: 'Picture', box: { frame: 0, x: 420, y: 1110, w: 460, h: 125 }, missing: false, now: 'A notebook lies in the best spot on the desk', todo: 'Put a cup and an open bag of beans here, close to the camera.', new_text: '', why: 'People scroll in about a second. If they do not see the product, they do not know the ad is for them.', level: 'high', certainty: 'inference' },
      { title: 'The headline does not say what you sell', part: 'Headline', box: { frame: 0, x: 66, y: 146, w: 762, h: 218 }, missing: false, now: '“Better mornings start here”', todo: 'Name the product and the reason to choose it.', new_text: 'Fresh coffee beans, roasted the day we ship', why: 'The strongest thing you have is at the bottom in small print. It should be the first thing people read.', level: 'high', certainty: 'inference' },
      { title: 'It is not clear what to do next', part: 'Bottom', box: { frame: 0, x: 72, y: 1140, w: 300, h: 84 }, missing: true, now: 'No button and no next step', todo: 'Add a short button that matches the page people land on.', new_text: 'See the coffee', why: 'A clear step brings fewer random clicks and more people who want to buy.', level: 'medium', certainty: 'hypothesis' }
    ],
    variants: [
      { who: 'Remote workers, 30–45', headline: 'Your home office runs on fresh coffee', picture: 'The same desk with a steaming cup and an open bag in front', why: 'Keeps the scene they know and adds the product.' },
      { who: 'People who care about taste', headline: 'Roasted the day we ship', picture: 'A close-up of beans and a roasting tray', why: 'Speaks to people who compare beans, not moods.' },
      { who: 'Gift buyers before Christmas', headline: 'Fresh coffee every month, as a gift', picture: 'The bag in a gift box on a kitchen table', why: 'The gift season is already in your market profile.' }
    ]
  }
};
