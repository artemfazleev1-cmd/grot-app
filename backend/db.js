// =====================================================================
// GROT Bar & Grill — In-memory database (seed data)
// Заменяется на реальную БД (Postgres/Mongo) без изменения API-слоя.
// =====================================================================

let _id = 1;
const id = () => _id++;
const now = () => new Date().toISOString();

// ---------- Пользователи (все роли) ----------
// БЕЗОПАСНОСТЬ: пароли ниже лежат в открытом виде в публичном репозитории,
// поэтому это ТОЛЬКО демо-данные для локальной разработки. В продакшене список
// стартует пустым: реальные пользователи приходят с диска (persistence),
// а первый владелец заводится из OWNER_PHONE / OWNER_PASSWORD (см. ensureDemoUsers).
const IS_PROD = process.env.NODE_ENV === 'production';
const DEV_SEED_USERS = [
  { id: id(), phone: '+66800000000', password: 'owner',  name: 'Владелец GROT', role: 'owner',   createdAt: now() },
  { id: id(), phone: '+66811111111', password: 'admin',  name: 'Администратор', role: 'admin',   createdAt: now() },
  { id: id(), phone: '+66822222222', password: 'waiter', name: 'Сомчай (офиц.)', role: 'waiter', createdAt: now() },
  { id: id(), phone: '+66833333333', password: 'cook',   name: 'Пхрак (повар)',  role: 'cook',   createdAt: now() },
  { id: id(), phone: '+66844444444', password: 'courier',name: 'Нанг (курьер)',  role: 'courier',createdAt: now() },
  { id: id(), phone: '+66855555555', password: 'client', name: 'Артём',          role: 'client', createdAt: '2024-11-02T10:00:00Z',
    stats: { totalSpent: 48200, ordersCount: 37, visits: 41, lastVisit: '2026-06-18T19:30:00Z' },
    favDishes: ['Бургер Smash с говядиной', 'Шашлык из свинины'], favDrinks: ['Erdinger Weissbier'] },
  { id: id(), phone: '+66866666666', password: 'client', name: 'Елена (VIP)',    role: 'client', createdAt: '2024-06-10T10:00:00Z',
    stats: { totalSpent: 127500, ordersCount: 88, visits: 95, lastVisit: '2026-06-21T20:10:00Z' },
    favDishes: ['Купаты'], favDrinks: ['Moose Craft Cider'] },
];
export const users = IS_PROD ? [] : DEV_SEED_USERS;

// Демо-аккаунты для входа (формат +66, совпадает с формой логина).
// Вызывается при старте ПОСЛЕ загрузки состояния с диска: если такого телефона
// в базе нет — аккаунт добавляется. Реальные/существующие данные не трогаются.
export const DEMO_USERS = [
  { phone: '+66800000000', password: 'owner',   name: 'Владелец GROT',   role: 'owner'   },
  { phone: '+66822222222', password: 'waiter',  name: 'Официант (демо)', role: 'waiter'  },
  { phone: '+66833333333', password: 'cook',    name: 'Повар (демо)',    role: 'cook'    },
  { phone: '+66844444444', password: 'courier', name: 'Курьер (демо)',   role: 'courier' },
];

// Роли, доступ к которым НИКОГДА не открывается публично известным паролем:
// они меняют меню, цены, персонал и настройки заведения.
const PRIVILEGED_ROLES = ['owner', 'admin'];

// Публичный стенд может пускать ревьюера, но только на уровне персонала смены.
// Включается переменной DEMO_LOGIN=true; по умолчанию выключено.
const DEMO_LOGIN = process.env.DEMO_LOGIN === 'true';
const REVIEWER_DEMO_USERS = DEMO_USERS.filter((d) => !PRIVILEGED_ROLES.includes(d.role));

// Все пароли, опубликованные в этом репозитории. Любой аккаунт с таким паролем
// считается публично доступным, кем бы он ни был заведён.
const PUBLIC_PASSWORDS = [...new Set([...DEV_SEED_USERS, ...DEMO_USERS].map((u) => u.password))];

// ВАЖНО (безопасность): пароли демо-аккаунтов лежат в открытом коде публичного
// репозитория, поэтому в продакшене привилегированные демо-аккаунты не создаются.
// Владелец заводится из OWNER_PHONE / OWNER_PASSWORD (задать в дашборде хостинга)
// и только если активного владельца ещё нет.
export function ensureDemoUsers() {
  let added = 0;
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const phone = process.env.OWNER_PHONE, password = process.env.OWNER_PASSWORD;
    // Отключённый владелец не считается: иначе после блокировки демо-аккаунта
    // система осталась бы совсем без владельца.
    const hasOwner = users.some((u) => u.role === 'owner' && u.active !== false);
    if (!hasOwner && phone && password) {
      users.push({ id: id(), phone: String(phone), password: String(password), name: 'Владелец', role: 'owner', active: true, createdAt: now() });
      added++;
    } else if (!hasOwner) {
      console.warn('⚠️ Активного владельца нет. Задайте OWNER_PHONE и OWNER_PASSWORD в переменных окружения.');
    }

    if (DEMO_LOGIN) {
      for (const d of REVIEWER_DEMO_USERS) {
        if (!users.find((u) => u.phone === d.phone)) {
          users.push({ id: id(), phone: d.phone, password: d.password, name: d.name, role: d.role, active: true, createdAt: now() });
          added++;
        }
      }
    }
    return added;
  }

  for (const d of DEMO_USERS) {
    if (!users.find((u) => u.phone === d.phone)) {
      users.push({ id: id(), phone: d.phone, password: d.password, name: d.name, role: d.role, active: true, createdAt: now() });
      added++;
    }
  }
  return added;
}

// Аккаунты, чей пароль опубликован в этом репозитории.
export function weakDemoAccounts(verify) {
  return users.filter((u) => PUBLIC_PASSWORDS.some((p) => verify(p, u.password)))
    .map((u) => `${u.role}:${u.phone}`);
}

// Закрывает доступ, открытый публично известным паролем.
//
// Одной проверки на старте мало: массив `users` в проде стартует пустым, но
// persistence поднимает с диска состояние, записанное когда-то в dev-режиме,
// вместе с демо-владельцем. Поэтому чистим не сид, а фактическое состояние.
//
// Аккаунты не удаляются — только отключаются (active: false) и им сбрасывается
// пароль на случайный, чтобы копия диска тоже была бесполезна. Владелец может
// включить учётку обратно, задав нормальный пароль.
export function lockDownPublicDemoAccounts(verify, randomSecret) {
  if (process.env.NODE_ENV !== 'production') return [];
  const locked = [];

  for (const u of users) {
    if (u.active === false) continue;
    if (!PUBLIC_PASSWORDS.some((p) => verify(p, u.password))) continue;

    // Персонал смены можно оставить как витрину, если стенд её явно разрешает.
    const isReviewerDemo = DEMO_LOGIN
      && !PRIVILEGED_ROLES.includes(u.role)
      && REVIEWER_DEMO_USERS.some((d) => d.phone === u.phone);
    if (isReviewerDemo) continue;

    u.active = false;
    u.password = randomSecret();
    locked.push(`${u.role}:${u.phone}`);
  }
  return locked;
}

// ---------- Категории и меню ----------
// Категории по группам: еда / напитки
export const categoryGroups = {
  food: [
    'Горячие блюда', 'Плов', 'Бургеры', 'Пицца', 'Тайская кухня', 'Салаты',
    'Фирменные маринады и соленья «Грот»', 'Супы', 'Гарниры',
    'Горячие закуски', 'Холодные закуски', 'Сырные закуски', 'Орехи и снеки', 'Рыбные и мясные закуски', 'Закуски к пиву',
  ],
  drinks: ['Разливное пиво', 'Бутылочное пиво', 'Вино', 'Крепкий алкоголь', 'Безалкогольные'],
};
export const categories = [...categoryGroups.food, ...categoryGroups.drinks];

// ---------- Склад / ингредиенты (ДО меню — рецепты ссылаются по id) ----------
// ING: slug -> id, чтобы рецепты блюд ссылались на ингредиенты надёжно.
const ING = {};
const ing = (slug, name, unit, qty, min, supplier, extra = {}) => {
  const o = { id: id(), slug, name, unit, qty, min, supplier, ...extra };
  ING[slug] = o.id;
  return o;
};
export const ingredients = [
  ing('pork',         'Свиная шея',               'г',  25000, 6000, 'Pattaya Meat Co.'),
  ing('chicken_filet','Куриное филе',             'г',  18000, 5000, 'Chonburi Farm'),
  ing('chicken_thigh','Куриное бедро (без кости)','г',  16000, 5000, 'Chonburi Farm'),
  ing('chicken_wings','Куриные крылышки',         'г',  14000, 4000, 'Chonburi Farm'),
  ing('duck',         'Утиное филе бедра',        'г',  9000,  3000, 'Bangkok Poultry'),
  ing('beef',         'Говядина 80/20',           'г',  20000, 6000, 'Pattaya Meat Co.'),
  ing('bun',          'Булочка бриошь',           'шт', 120,   40,   'German Bakery'),
  ing('cheddar',      'Сыр Чеддер',               'г',  6000,  2000, 'Import EU'),
  ing('onion',        'Лук репчатый',             'г',  12000, 3000, 'Local Market'),
  ing('red_onion',    'Лук красный',              'г',  6000,  2000, 'Local Market'),
  ing('cabbage',      'Капуста белокочанная',     'г',  10000, 3000, 'Local Market'),
  ing('carrot',       'Морковь',                  'г',  6000,  2000, 'Local Market'),
  ing('fries',        'Картофель фри «Решётка»',  'шт', 600,   150,  'Food Service TH'),
];

const m = (name, category, price, description, opts = {}) => ({
  id: id(), name, nameEn: opts.nameEn ?? null, category, group: opts.group || 'food', price, description,
  available: opts.available !== false,
  weight: opts.weight ?? null,        // вес/объём порции
  style: opts.style ?? null,          // стиль (для пива)
  calories: opts.calories ?? null,
  composition: opts.composition ?? '',
  popular: !!opts.popular,
  isNew: !!opts.isNew,
  image: opts.image ?? `https://source.unsplash.com/600x400/?${encodeURIComponent(opts.q || name)}`,
  // технологическая карта: расход ингредиентов на 1 порцию (ingredientId -> кол-во)
  recipe: opts.recipe ?? {},
});

// Реальное меню GROT (Pattaya) + техкарты (расход сырья на порцию по картам шефа)
export const menu = [
  // ----- ЕДА · Шашлык и гриль -----
  // Вес, цены и составы — по карточкам кухни (2026-08-28). Составы дословно.
  m('Шашлык из свинины', 'Горячие блюда', 250, 'Сочный и нежный свиной шашлык, идеально приготовленный на гриле.', {
    nameEn: 'Pork Shashlik', weight: '250 г', composition: 'Свиная шея, маринованный лук, фирменный соус пряно-томатный GROT.', calories: 540, popular: true, image: '/menu/pork-skewer.jpg',
    recipe: { [ING.pork]: 250, [ING.onion]: 60 } }),
  m('Шашлык из филе утки', 'Горячие блюда', 300, 'Премиальная утка с хрустящей корочкой и насыщенным вкусом.', {
    nameEn: 'Duck Fillet Shashlik', weight: '200 г', composition: 'Филе утки, маринованный лук, фирменный соус пряно-томатный GROT.', calories: 560, popular: true, image: '/menu/duck-skewer.jpg',
    recipe: { [ING.duck]: 250, [ING.onion]: 30 } }),
  m('Куриные крылышки на углях', 'Горячие блюда', 250, 'Сочные куриные крылышки, приготовленные на углях до идеальной корочки.', {
    nameEn: 'Charcoal-Grilled Chicken Wings', weight: '6 шт.', composition: 'Куриные крылья, маринованный лук, фирменный соус пряно-томатный GROT.', calories: 620, popular: true, image: '/menu/chicken-wings.jpg',
    recipe: { [ING.chicken_wings]: 360 } }),
  m('Шашлык из бедра молодого цыплёнка', 'Горячие блюда', 250, '', {
    nameEn: 'Young Chicken Thigh Shashlik', weight: '250 г', composition: 'Бедро молодого цыплёнка, маринованный лук, фирменный соус пряно-томатный GROT.', image: null }),
  m('Шашлык из куриных крыльев', 'Горячие блюда', 300, '', {
    nameEn: 'Chicken Wing Shashlik', weight: '300 г', composition: 'цельное куриное крыло, маринованный лук, фирменный соус пряно-томатный GROT', image: null }),
  m('Свиные рёбрышки в пивном маринаде', 'Горячие блюда', 250, '', {
    nameEn: 'Pork Ribs in Beer Marinade', weight: '250 г', composition: 'Свиные рёбра, маринованный лук, горчичный соус.', image: null }),
  m('Антрекот', 'Горячие блюда', 250, '', {
    nameEn: 'Pork Entrecôte', weight: '250 г', composition: 'Мясо свинины на ребре, маринованный лук, фирменный соус пряно-томатный GROT.', image: null }),
  m('Шашлык из баранины', 'Горячие блюда', 450, '', {
    nameEn: 'Lamb Shashlik', weight: '200 г', composition: 'Мякоть бедра баранины, маринованный лук, фирменный соус пряно-томатный GROT.', image: null }),
  m('Шашлык из скумбрии', 'Горячие блюда', 300, '', {
    nameEn: 'Mackerel Shashlik', weight: '250 г', composition: 'Скумбрия, маринованный лук, картофельные дольки, белый соус, лимон.', image: null }),
  m('Куриное бедро в сливочном соусе', 'Горячие блюда', 300, '', {
    nameEn: 'Chicken Thigh in Cream Sauce', weight: '350 г', composition: 'Бедро молодого цыплёнка, сливочно-сырный соус, зелёное масло, кинза.', image: null }),
  m('Копчёная скумбрия с отварным картофелем', 'Горячие блюда', 250, '', {
    nameEn: 'Smoked Mackerel Fillet with Boiled Potatoes', weight: '300 г', composition: 'Картофель отварной, филе копчёной скумбрии, соль, перец, цедра лайма.', image: null }),
  m('Копчёная сельдь с отварным картофелем', 'Горячие блюда', 250, '', {
    nameEn: 'Smoked Herring Fillet with Boiled Potatoes', weight: '300 г', composition: 'Картофель отварной, филе копчёной сельди, соль, перец, цедра лайма, паприка.', image: null }),
  m('Креветки в пиве', 'Горячие блюда', 350, '', {
    nameEn: 'Beer-Boiled Unpeeled Shrimp', weight: '250 г', composition: 'Неочищенные креветки, пиво, соль, специи.', image: null }),
  m('Утка конфи', 'Горячие блюда', 350, '', {
    nameEn: 'Duck Confit', weight: '350 г', composition: 'Утиная ножка, картофельное пюре, фирменный соус GROT.', image: null }),
  m('Стейк из сёмги на углях', 'Горячие блюда', 450, '', {
    nameEn: 'Charcoal-Grilled Salmon Steak', weight: '300 г', composition: 'Сёмга, спаржа, лимон, сливочно-чесночный соус.', image: null }),

  // ----- ЕДА · Купаты -----
  // Куриные купаты сняты с меню решением кухни (см. MENU_RETIRED ниже).
  m('Купаты свиные', 'Горячие блюда', 250, '', {
    nameEn: 'Pork Kupaty Sausages', weight: '200 г', composition: 'Мясо свинины, свиной шпик, свиная черева, салат из овощей, mini waffle hashbrown, маринованный лук, горчичный соус.', image: null }),
  m('Купаты домашние из курицы и свинины', 'Горячие блюда', 250, '', {
    nameEn: 'Chicken and Pork Kupaty Sausages', weight: '200 г', composition: 'Мясо свинины, мясо курицы, свиная черева, салат из овощей, mini waffle hashbrown, маринованный лук, горчичный соус.', image: null }),

  // ----- ЕДА · Плов -----
  // Свой раздел: в списке кухни плов вынесен отдельно от горячих блюд.
  m('Плов из австралийской говядины', 'Плов', 350, '', {
    nameEn: 'Australian Beef Pilaf', weight: '400 г', composition: 'Рис басмати, мясо говядины, морковь, чеснок, перец, специи, салат ачикчук.', image: null }),
  m('Плов из новозеландской баранины', 'Плов', 350, '', {
    nameEn: 'New Zealand Lamb Pilaf', weight: '400 г', composition: 'Рис басмати, мясо баранины, морковь, чеснок, перец, специи, салат ачикчук.', image: null }),

  // ----- ЕДА · Бургеры -----
  // Названия — как в печатной карте и в списке кухни, по-английски (как у пива
  // и вина), поэтому name и nameEn совпадают. Все на булочке бриошь
  // с фирменным соусом: говяжьи по 300 бат, куриные по 250.
  m('Beef smash burger', 'Бургеры', 300, 'Фирменный рецепт нашего шеф-повара: две говяжьи котлеты smash, расплавленный чеддер, фирменный соус, мягкая булочка бриошь.', {
    nameEn: 'Beef Smash Burger', weight: '300 г', composition: 'Булочка бриошь, две smash-котлеты из говядины, сыр чеддер, маринованные огурцы, свежий красный лук, чипсы, фирменный соус.', calories: 920, popular: true, image: '/menu/smash-burger.jpg',
    recipe: { [ING.beef]: 180, [ING.bun]: 1, [ING.cheddar]: 40, [ING.red_onion]: 15 } }),
  m('Beef smash burger bacon', 'Бургеры', 300, '', {
    nameEn: 'Beef Smash Burger with Bacon', weight: '300 г', composition: 'Булочка бриошь, две smash-котлеты из говядины, сыр чеддер, копчёный бекон, маринованные огурцы, красный лук, фирменный соус.', image: null }),
  m('Beef smash burger с халапеньо', 'Бургеры', 300, '', {
    nameEn: 'Beef Smash Burger with Jalapeño', weight: '300 г', composition: 'Булочка бриошь, две smash-котлеты из говядины, сыр чеддер, халапеньо, фирменный соус.', image: null }),
  m('Beef mushroom burger', 'Бургеры', 300, '', {
    nameEn: 'Beef Mushroom Burger', weight: '300 г', composition: 'Булочка бриошь, две smash-котлеты из говядины, сыр чеддер, творожный сыр, шампиньоны, фирменный соус.', image: null }),
  m('Beef Burger', 'Бургеры', 300, '', {
    nameEn: 'Beef Burger', weight: '300 г', composition: 'Булочка бриошь, котлета из говядины, помидор, карамелизированный лук, копчёный бекон, салат айсберг, фирменный соус.', image: null }),
  m('Beef Cheeseburger', 'Бургеры', 300, '', {
    nameEn: 'Beef Cheeseburger', weight: '300 г', composition: 'Булочка бриошь, котлета из говядины, сыр чеддер, помидор, маринованный огурец, салат айсберг, фирменный соус.', image: null }),
  m('Pulled pork burger', 'Бургеры', 300, '', {
    nameEn: 'Pulled Pork Burger', weight: '300 г', composition: 'Булочка бриошь, рваная свинина, сыр чеддер, сыр пармезан, маринованный огурец, фирменный соус.', image: null }),
  m('Chicken mushroom burger', 'Бургеры', 250, '', {
    nameEn: 'Chicken Mushroom Burger', weight: '270 г', composition: 'Булочка бриошь, мясо курицы, сыр чеддер, творожный сыр, шампиньоны, красный лук, салат айсберг, фирменный соус.', image: null }),
  m('Chicken burger с халапеньо', 'Бургеры', 250, '', {
    nameEn: 'Chicken Burger with Jalapeño', weight: '270 г', composition: 'Булочка бриошь, мясо курицы, сыр чеддер, маринованный огурец, салат айсберг, халапеньо, фирменный соус.', image: null }),
  m('Chicken cheese burger', 'Бургеры', 250, '', {
    nameEn: 'Chicken Cheese Burger', weight: '270 г', composition: 'Булочка бриошь, мясо курицы, сыр чеддер, сыр моцарелла, салат айсберг, маринованный огурец, фирменный соус.', image: null }),

  // ----- ЕДА · Тайская кухня -----
  // Вес вынесен в поле weight (в печатной карте он отдельной колонкой),
  // поэтому из названий убран — см. MENU_RENAME_TO.
  m('Гребешки на гриле с чесночно-сливочным соусом', 'Тайская кухня', 350, '', {
    nameEn: 'Grilled Scallops with Creamy Garlic Sauce', weight: '150 г', composition: 'Гребешки, спаржа, мини-кукуруза, болгарский перец, сливочное масло, чеснок, сливки, оливковое масло, соль, перец, съедобные цветы и травы.', image: null }),
  m('Креветки и морепродукты на горячей сковороде', 'Тайская кухня', 340, '', {
    nameEn: 'Prawns and Seafood on a Sizzling Skillet', weight: '400 г', composition: 'Речные креветки, кальмар, мидии, сладкая кукуруза, болгарский перец, лимон, сливочное масло, чеснок, оливковое масло, соль, чёрный перец, кинза.', image: null }),
  m('Хор Мок Талай - морепродукты с карри в кокосе', 'Тайская кухня', 280, 'Подаётся в молодом кокосе.', {
    nameEn: 'Hor Mok Talay - Seafood Curry in Coconut', weight: '220 г', composition: 'Креветки, кальмар, филе рыбы, мякоть молодого кокоса, кокосовое молоко, яйцо, красная карри-паста, рыбный соус, пальмовый сахар, листья каффир-лайма, красный чили, тайский базилик, кокосовые сливки. Подаётся в молодом кокосе.', image: null }),
  m('Пла Кунг — острый тайский салат с креветками', 'Тайская кухня', 280, '', {
    nameEn: 'Pla Goong — Spicy Thai Shrimp Salad', weight: '300 г', composition: 'креветки, лемонграсс, шалот, чили птичий глаз, кулантро, зелёный лук, мята; заправка: рыбный соус, сок лайма, сахар, паста чили', image: null }),
  m('Намток Кор Му — острый салат из свиной шеи', 'Тайская кухня', 240, '', {
    nameEn: 'Nam Tok Kor Moo — Spicy Grilled Pork Neck Salad', weight: '200 г', composition: 'свиная шея на гриле, кулантро, шалот, зелёный лук; заправка: рыбный соус, сок лайма, молотый чили, обжаренная рисовая мука, глутамат натрия', image: null }),
  m('Сом Там Тай', 'Тайская кухня', 250, '', {
    nameEn: 'Som Tam Thai', weight: '300 г', composition: 'Зелёная папайя, сушёные креветки, молотый арахис, помидоры черри, чили, съедобные цветы. Соус: тамариндовая паста, рыбный соус, пальмовый сахар, сок лайма.', image: null }),
  m('Том Ям Кунг', 'Тайская кухня', 230, '', {
    nameEn: 'Tom Yum Kung', weight: '400 г', composition: 'Белые креветки, грибы, галангал, лемонграсс, листья каффир-лайма, шалот. Соус: тамариндовая паста, рыбный соус, пальмовый сахар, сок лайма, чили-масло, кокосовое молоко.', image: null }),
  m('Пад Тай с креветками', 'Тайская кухня', 200, '', {
    nameEn: 'Pad Thai with Shrimp', weight: '300 г', composition: 'Креветки, рисовая лапша, яйцо, тофу, сладкая редька, дроблёный арахис, китайский лук, ростки фасоли. Соус: тамаринд, рыбный соус, пальмовый сахар, сладкий чили, чили-масло.', image: null }),
  m('Жаренный рис в ананасе', 'Тайская кухня', 180, '', {
    nameEn: 'Pineapple Fried Rice', weight: '350 г', composition: 'Креветки, охлаждённый рис, ананас, яйцо, лук, зелёный лук, изюм, кешью, масло. Приправы: куркума, устричный соус, светлый соевый соус, рыбный соус.', image: null }),
  // Карточка повара (Александр, WhatsApp), 2026-09-16.
  m('Кау Пад Тай', 'Тайская кухня', 150, '', {
    nameEn: 'Khao Pad Thai — Fried Rice with Chicken', weight: '300 г', composition: 'Рис, курица, кукуруза, зелёный горошек, морковь, яйцо, чеснок, лук, лайм.', image: null }),
  m('Капуста с рыбным соусом', 'Тайская кухня', 120, '', {
    nameEn: 'Cabbage with Fish Sauce', weight: '250 г', composition: 'капуста, рыбный соус, чеснок', image: null }),
  // Позиции нет в печатной карте — оставлена как есть до решения по ней.
  m('Мидии в белом вине с чесноком и травами (560 г)', 'Тайская кухня', 170, '', { nameEn: 'Mussels in White Wine, Garlic & Herbs (560 g)', image: null }),

  // ----- ЕДА · Салаты -----
  m('Салат Луи с креветками', 'Салаты', 260, 'Фирменный салат шефа.', {
    nameEn: 'Shrimp Louie — GROT Chef’s Special', weight: '300 г', composition: 'отварные креветки, микс салатных листьев, авокадо, спаржа, помидоры черри, огурец, редис, яйцо, лимон; соус Луи: майонез, кетчуп, чили-соус, лимонный сок, вустерский соус, рубленый корнишон, паприка', image: null }),
  m('Плейбой', 'Салаты', 240, '', {
    nameEn: 'Playboy Salad', weight: '350 г', composition: 'Куриные сердечки, маринованные огурцы, репчатый лук, майонез, растительное масло.', image: null }),
  m('Нисуаз с тунцом и анчоусами', 'Салаты', 220, '', {
    nameEn: 'Niçoise Salad with Tuna & Anchovies', weight: '200 г', composition: 'салат, консервированный тунец, помидоры черри, перепелиные яйца, стручковая фасоль, молодой картофель, оливки, красный лук; заправка: оливковое масло, дижонская горчица, бальзамический уксус, анчоусы', image: null }),
  m('Аджапсандал', 'Салаты', 250, '', {
    nameEn: 'Ajapsandali', weight: '250 г', composition: 'Баклажаны, болгарский перец, помидоры, чеснок, кинза, петрушка, гранатовый соус.', image: null }),
  m('Вальдорф', 'Салаты', 190, '', {
    nameEn: 'Waldorf Salad', weight: '220 г', composition: 'куриное филе, виноград без косточек, грецкие орехи, яблоки, стебли сельдерея, салат; заправка: майонез, лимонный сок, чёрный перец', image: null }),
  m('Цезарь', 'Салаты', 300, '', {
    nameEn: 'Caesar Salad', weight: '250 г', composition: 'Салат айсберг, куриное филе, помидоры черри, гренки, пармезан, чеснок, фирменный соус.', image: null }),
  m('Салат из свежей тыквы', 'Салаты', 140, '', {
    nameEn: 'Fresh Pumpkin Salad', weight: '160 г', composition: 'Тыква, морковь, листья салата, яблоки, гранат. Заправка: оливковое масло, красный винный уксус, мёд.', image: null }),
  m('Овощной салат с болгарским перцем', 'Салаты', 120, '', {
    nameEn: 'Vegetable & Bell Pepper Salad', weight: '250 г', composition: 'Огурцы, помидоры, болгарский перец, зелень, оливковое масло, бальзамический уксус.', image: null }),
  m('Битые огурцы', 'Салаты', 100, '', {
    nameEn: 'Smashed Cucumber Salad', weight: '200 г', composition: 'огурец, зелёный лук, кинза; маринад: чеснок, имбирь, чёрный перец, соевый соус, сахар, растительное масло, яблочный уксус', image: null }),
  m('Витаминный', 'Салаты', 100, '', {
    nameEn: 'Vitamin Salad', weight: '150 г', composition: 'Капуста, морковь, сахар, соль, уксус, растительное масло.', image: null }),

  // ----- ЕДА · Закуски к пиву -----
  m('Копчёные свиные уши', 'Рыбные и мясные закуски', 300, '', {
    nameEn: 'Smoked Pork Ears', weight: '100 г', composition: 'Свиные уши, чеснок, специи.', image: null }),
  m('Ржаные сухарики', 'Горячие закуски', 60, 'В ассортименте.', {
    nameEn: 'Assorted Rye Croutons', weight: '60 г', composition: 'В ассортименте.', image: null }),
  m('Вяленая говядина', 'Рыбные и мясные закуски', 200, 'Домашняя вяленая говядина — насыщенный вкус, идеально к пиву.', {
    nameEn: 'Beef Jerky', weight: '50 г', composition: 'Говядина, соль, специи.', image: null }),
  m('Луковые кольца', 'Горячие закуски', 140, '', {
    nameEn: 'Onion Rings', weight: '100 г', composition: 'Лук, панировка, специи.', image: null }),
  m('Сырные стрипсы (холодные)', 'Холодные закуски', 60, 'Пармезановые сырные снеки Regale в ассортименте: классические, с розмарином, с трюфелем, с орегано.', {
    nameEn: 'Cold Cheese Strips', weight: '2 шт.', composition: 'Пармезановые сырные снеки Regale в ассортименте: классические, с розмарином, с трюфелем, с орегано.', image: null }),
  m('Соломка копчёная — чечил «Паутинка»', 'Сырные закуски', 120, '', {
    composition: 'Копчёный сыр чечил.', nameEn: 'Smoked Chechil Cheese Strings', weight: '30 г', image: null }),
  m('Соломка белая — чечил «Паутинка»', 'Сырные закуски', 120, '', {
    composition: 'Белый сыр чечил.', nameEn: 'White Chechil Cheese Strings', weight: '30 г', image: null }),
  m('Соломка рыбная вяленая', 'Закуски к пиву', 130, '', {
    nameEn: 'Dried Fish Strings', weight: '50 г', image: null }),
  m('Картофель фри', 'Гарниры', 100, 'Хрустящая золотистая картошка фри с солью.', {
    nameEn: 'French Fries', weight: '100 г', composition: 'Картофель, растительное масло, соль.', image: null }),
  m('Креветки варёные в пиве (250 г)', 'Закуски к пиву', 350, '', { nameEn: 'Beer-Boiled Shrimp (250 g)', image: null }),
  m('Пита (лепёшка)', 'Гарниры', 60, 'Свежая лепёшка, выпеченная до румяной корочки.', {
    nameEn: 'Pita Flatbread', composition: 'Пшеничная лепёшка.', image: null }),

  // ----- НАПИТКИ · Бутылочное пиво -----
  m('Weihenstephaner Original Helles', 'Бутылочное пиво', 190, 'Мягкое, лёгкое и освежающее.', { group: 'drinks', weight: '0.5 л', style: 'Pale Lager', composition: 'светлый солод, хмель', popular: true, image: '/menu/weihenstephaner-helles.jpg' }),
  m('Weihenstephaner Hefe Weissbier', 'Бутылочное пиво', 190, 'Немецкое светлое пшеничное нефильтрованное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Wheat Beer', composition: 'пшеничный солод, хмель', image: '/menu/weihenstephaner-hefe.jpg' }),
  m('Weihenstephaner Hefeweissbier Dunkel', 'Бутылочное пиво', 190, 'Немецкое тёмное пшеничное нефильтрованное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Dark Wheat Beer', composition: 'тёмный пшеничный солод, хмель', image: null }),
  m('Erdinger Weissbier', 'Бутылочное пиво', 220, 'Немецкое светлое пшеничное нефильтрованное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Wheat Beer', composition: 'пшеничный солод, хмель', popular: true, image: '/menu/erdinger-weissbier-bottle.jpg' }),
  m('Erdinger Dunkel', 'Бутылочное пиво', 220, 'Баварское тёмное пшеничное нефильтрованное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Dark Wheat Beer', composition: 'тёмный солод, хмель', image: '/menu/erdinger-dunkel-bottle.jpg' }),
  m('Krombacher Weizen', 'Бутылочное пиво', 200, 'Немецкое светлое пшеничное нефильтрованное пиво.', { group: 'drinks', nameEn: 'Krombacher Weizen', weight: '0,5 л', style: 'Wheat Beer', composition: 'пшеничный солод, хмель', image: null, isNew: true }),
  m('Paulaner Weissbier Dunkel', 'Бутылочное пиво', 240, 'Немецкое тёмное пшеничное нефильтрованное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Dark Wheat Beer', composition: 'тёмный пшеничный солод, хмель', image: '/menu/paulaner-weissbier-dunkel.jpg' }),
  m('Paulaner Hefe Weissbier', 'Бутылочное пиво', 240, 'Немецкое светлое пшеничное нефильтрованное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Wheat Beer', composition: 'пшеничный солод, хмель', image: '/menu/paulaner-hefe-bottle.jpg' }),
  m('Paulaner Münchner Hell Lager', 'Бутылочное пиво', 240, 'Немецкий светлый мюнхенский лагер.', { group: 'drinks', weight: '0,5 л', style: 'Pale Lager', composition: 'светлый солод, хмель', image: null }),
  m('Hofbräu Münchner Weisse', 'Бутылочное пиво', 230, 'Немецкое светлое пшеничное нефильтрованное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Wheat Beer', composition: 'пшеничный солод, хмель', image: '/menu/hofbrau-munchner-weisse.jpg' }),
  m('Hofbräu Schwarze Weisse', 'Бутылочное пиво', 210, 'Немецкое тёмное пшеничное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Dark Wheat Beer', composition: 'тёмный пшеничный солод, хмель', image: '/menu/hofbrau-schwarze-weisse.jpg' }),
  m('Arcobrau Urfass Lager', 'Бутылочное пиво', 210, 'Немецкий светлый лагер.', { group: 'drinks', weight: '0,5 л', style: 'Pale Lager', composition: 'светлый солод, хмель', image: null }),
  m('Franziskaner Dunkel', 'Бутылочное пиво', 190, 'Немецкое тёмное пшеничное пиво.', { group: 'drinks', weight: '0,5 л', style: 'Dark Wheat Beer', composition: 'тёмный солод, хмель', image: '/menu/franziskaner-dunkel.jpg' }),
  m('Bitburger Beer 0.0% (безалкогольное)', 'Бутылочное пиво', 180, 'Немецкий безалкогольный пилснер.', { group: 'drinks', weight: '0,33 л', style: 'Alcohol-Free Pilsner', composition: 'светлый солод, хмель', image: null }),
  // Сняты с меню 2026-08-28 (см. MENU_RETIRED): в карте и списке кухни их нет.
  // Позиции не удаляются — история заказов и отчёты на них ссылаются.
  m('Franziskaner Weissbier', 'Бутылочное пиво', 190, 'Классическое немецкое пшеничное — мягкое и фруктовое.', { group: 'drinks', style: 'Wheat Beer', composition: 'пшеничный солод, хмель', image: '/menu/franziskaner-weissbier.jpg' }),
  m('Guinness Draught Stout (банка)', 'Бутылочное пиво', 280, '', { group: 'drinks', nameEn: 'Guinness Draught Stout (can)', image: null }),
  // ----- НАПИТКИ · Сидр -----
  m('Moose Craft Cider', 'Бутылочное пиво', 100, 'Тайский крафтовый яблочный сидр.', { group: 'drinks', weight: '0,33 л', style: 'Apple Cider', composition: 'тайский яблочный сидр', popular: true, image: '/menu/moose-craft-cider.jpg' }),

  // ----- НАПИТКИ · Разливное пиво -----
  m('Weihenstephaner Original Helles (разливное)', 'Разливное пиво', 230, 'Немецкий светлый лагер.', { group: 'drinks', nameEn: 'Weihenstephaner Original Helles (draft)', weight: '0,5 л', style: 'Pale Lager', image: null }),
  m('Arcobrau Urfass (разливное)', 'Разливное пиво', 230, 'Немецкий светлый лагер.', { group: 'drinks', nameEn: 'Arcobrau Urfass (draft)', weight: '0,5 л', style: 'Pale Beer', image: null }),
  m('Hofbräu Original Münchner Hell (разливное)', 'Разливное пиво', 260, 'Немецкий светлый лагер.', { group: 'drinks', nameEn: 'Hofbräu Original Münchner Hell (draft)', weight: '0,5 л', style: 'Pale Lager', image: null }),
  m('Paulaner Hefe Weissbier (разливное)', 'Разливное пиво', 260, 'Немецкое светлое пшеничное нефильтрованное пиво.', { group: 'drinks', nameEn: 'Paulaner Hefe Weissbier (draft)', weight: '0,5 л', style: 'Wheat Beer', image: null }),
  m('Paulaner Dunkel Weissbier (разливное)', 'Разливное пиво', 260, 'Немецкое тёмное пшеничное нефильтрованное пиво.', {
    group: 'drinks', nameEn: 'Paulaner Dunkel Weissbier (draft)', weight: '0,5 л', style: 'Dark Wheat Beer', image: '/menu/paulaner-dunkel-draft.jpg' }),
  m('Erdinger Dunkel (разливное)', 'Разливное пиво', 230, 'Немецкое тёмное пшеничное пиво.', { group: 'drinks', nameEn: 'Erdinger Dunkel (draft)', weight: '0,4 л', style: 'Dark Wheat Beer', image: null }),
  m('Бельгийское нефильтрованное (разливное)', 'Разливное пиво', 190, 'Светлое нефильтрованное.', { group: 'drinks', nameEn: 'Belgian Unfiltered Beer (draft)', weight: '0.4 л', style: 'Pale Unfiltered', image: null }),
  m('Ирландский эль (разливное)', 'Разливное пиво', 120, 'Традиционный ирландский эль.', { group: 'drinks', nameEn: 'Irish Ale (draft)', weight: '0.4 л', style: 'Ale', image: null }),
  m('Жигулёвское (разливное)', 'Разливное пиво', 160, 'Светлый лагер.', { group: 'drinks', nameEn: 'Zhigulevskoye (draft)', weight: '0,4 л', style: 'Pale Lager', image: null }),
  m('Krombacher Pils (разливное)', 'Разливное пиво', 220, 'Немецкий светлый пилснер.', {
    group: 'drinks', nameEn: 'Krombacher Pils (draft)', weight: '0,5 л', style: 'Pilsner', image: '/menu/krombacher-pils-draft.png', isNew: true }),

  // ----- НАПИТКИ · Винная карта -----
  // Раздела нет в присланной печатной карте — прайс как был.
  // Названия — марки, поэтому name и nameEn совпадают (как у пива).
  m('Prosecco', 'Вино', 1500, 'Сухое итальянское игристое вино.', { weight: 'бутылка', group: 'drinks', nameEn: 'Prosecco', style: 'Sparkling', image: null }),
  m('Riesling', 'Вино', 1200, 'Белое вино из винограда Рислинг.', { weight: 'бутылка', group: 'drinks', nameEn: 'Riesling', style: 'White', image: null }),
  m('Moscato d’Asti', 'Вино', 1500, 'Сладкое ароматное игристое вино.', { weight: 'бутылка', group: 'drinks', nameEn: 'Moscato d’Asti', style: 'Sparkling Sweet', image: null }),
  m('Contarini Prosecco DOC Treviso Millesimato Extra Dry', 'Вино', 1450, 'Итальянское игристое вино Extra Dry.', { weight: 'бутылка', group: 'drinks', nameEn: 'Contarini Prosecco DOC Treviso Millesimato Extra Dry', style: 'Sparkling', image: null }),
  m('Les Pins d’Aubane Rosé de France', 'Вино', 700, 'Розовое французское вино.', { weight: 'бутылка', group: 'drinks', nameEn: 'Les Pins d’Aubane Rosé de France', style: 'Rosé', image: null }),
  m('Les Solstices Blanc de France', 'Вино', 750, 'Белое французское вино.', { weight: 'бутылка', group: 'drinks', nameEn: 'Les Solstices Blanc de France', style: 'White', image: null }),
  m('Immortale Blanc de Blancs Organic Wine', 'Вино', 1950, 'Органическое игристое белое вино.', { weight: 'бутылка', group: 'drinks', nameEn: 'Immortale Blanc de Blancs Organic Wine', style: 'White Organic', image: null }),
  m('Fournier Cidre de Normandie Doux 2.5%', 'Вино', 550, 'Сладкий нормандский сидр, 2,5%.', { weight: 'бутылка', group: 'drinks', nameEn: 'Fournier Cidre de Normandie Doux 2.5%', style: 'Cider', image: null }),
  m('Grande Alberone Rosso Vino d’Italia', 'Вино', 1300, 'Красное вино Италии.', { weight: 'бутылка', group: 'drinks', nameEn: 'Grande Alberone Rosso Vino d’Italia', style: 'Red', image: null }),
  m('Les Solstices Rouge de France Cuvée Tradition', 'Вино', 750, 'Красное французское вино.', { weight: 'бутылка', group: 'drinks', nameEn: 'Les Solstices Rouge de France Cuvée Tradition', style: 'Red', image: null }),
  m('Correa Familia Lisoni Sauvignon Blanc Estate Bottled', 'Вино', 750, 'Белое вино Sauvignon Blanc.', { weight: 'бутылка', group: 'drinks', nameEn: 'Correa Familia Lisoni Sauvignon Blanc Estate Bottled', style: 'White', image: null }),
  m('Birchgrove Bird’s Block Cuvée Inspiring Red', 'Вино', 650, 'Красное вино.', { weight: 'бутылка', group: 'drinks', nameEn: 'Birchgrove Bird’s Block Cuvée Inspiring Red', style: 'Red', image: null }),
  m('4 Diablos Carménère Central Valley', 'Вино', 650, 'Красное вино Carmenere.', { weight: 'бутылка', group: 'drinks', nameEn: '4 Diablos Carménère Central Valley', style: 'Red', image: null }),
  m('Puntí Ferrer Limited Edition Sauvignon Blanc', 'Вино', 750, 'Белое вино Sauvignon Blanc.', { weight: 'бутылка', group: 'drinks', nameEn: 'Puntí Ferrer Limited Edition Sauvignon Blanc', style: 'White', image: null }),
  m('Grande Alberone Moscato Spumante Dolce', 'Вино', 1600, 'Сладкое игристое вино Москато.', { weight: 'бутылка', group: 'drinks', nameEn: 'Grande Alberone Moscato Spumante Dolce', style: 'Sparkling Sweet', image: null }),

  // Вино на розлив (wine on tap) — та же категория «Вино», формат вынесен в название.
  m('Mont Clair White Celebration (розлив)', 'Вино', 150, 'Белое вино, розлив.', { weight: 'бокал', group: 'drinks', nameEn: 'Mont Clair White Celebration (on tap)', image: null }),
  m('Mont Clair Red Celebration (розлив)', 'Вино', 150, 'Красное вино, розлив.', { weight: 'бокал', group: 'drinks', nameEn: 'Mont Clair Red Celebration (on tap)', image: null }),

  // ----- НАПИТКИ · Крепкий алкоголь -----
  // В печатной карте у каждой марки две цены: шот 30 мл и бутылка.
  // Позиция в системе одна цена = одна строка, поэтому формат вынесен в название.
  m('Sang Som Rum (шот 30 мл)', 'Крепкий алкоголь', 80, 'Тайский ром.', { group: 'drinks', nameEn: 'Sang Som Rum (shot 30 ml)', weight: '30 мл', image: null }),
  m('Sang Som Rum (бутылка 0.3 л)', 'Крепкий алкоголь', 350, 'Тайский ром.', { group: 'drinks', nameEn: 'Sang Som Rum (bottle 0.3 L)', weight: '0,3 л', image: null }),
  m('Vodka ABSOLUT (шот 30 мл)', 'Крепкий алкоголь', 120, 'Шведская водка.', { group: 'drinks', nameEn: 'Vodka ABSOLUT (shot 30 ml)', weight: '30 мл', image: null }),
  m('Vodka ABSOLUT (бутылка 0.7 л)', 'Крепкий алкоголь', 1900, 'Шведская водка.', { group: 'drinks', nameEn: 'Vodka ABSOLUT (bottle 0.7 L)', weight: '0,7 л', image: null }),
  m('Vodka ABSOLUT (бутылка 1 л)', 'Крепкий алкоголь', 2500, 'Шведская водка.', { group: 'drinks', nameEn: 'Vodka ABSOLUT (bottle 1 L)', weight: '1 л', image: null }),
  m('Перша Гільдія (шот 30 мл)', 'Крепкий алкоголь', 160, 'Украинская водка.', { group: 'drinks', nameEn: 'Persha Hildiia (shot 30 ml)', weight: '30 мл', image: null }),
  m('Перша Гільдія (бутылка 0.7 л)', 'Крепкий алкоголь', 2600, 'Украинская водка.', { group: 'drinks', nameEn: 'Persha Hildiia (bottle 0.7 L)', weight: '0,7 л', image: null }),
  m('Black Label (шот 30 мл)', 'Крепкий алкоголь', 200, 'Купажированный шотландский виски.', { group: 'drinks', nameEn: 'Black Label (shot 30 ml)', weight: '30 мл', image: null }),
  m('Black Label (бутылка 1 л)', 'Крепкий алкоголь', 4500, 'Купажированный шотландский виски.', { group: 'drinks', nameEn: 'Black Label (bottle 1 L)', weight: '1 л', image: null }),
  m('GILBEY’S Vodka (шот 30 мл)', 'Крепкий алкоголь', 80, 'Водка.', { group: 'drinks', nameEn: 'GILBEY’S Vodka (shot 30 ml)', weight: '30 мл', image: null }),
  m('GILBEY’S Vodka (бутылка 0.7 л)', 'Крепкий алкоголь', 900, 'Водка.', { group: 'drinks', nameEn: 'GILBEY’S Vodka (bottle 0.7 L)', weight: '0,7 л', image: null }),
  m('GILBEY’S Gin (шот 30 мл)', 'Крепкий алкоголь', 80, 'Сухой джин в лондонском стиле.', { group: 'drinks', nameEn: 'GILBEY’S Gin (shot 30 ml)', weight: '30 мл', image: null }),
  m('GILBEY’S Gin (бутылка 0.7 л)', 'Крепкий алкоголь', 900, 'Сухой джин в лондонском стиле.', { group: 'drinks', nameEn: 'GILBEY’S Gin (bottle 0.7 L)', weight: '0,7 л', image: null }),

  // ----- НАПИТКИ · Соки -----
  m('Orange Juice', 'Безалкогольные', 50, '', {
    group: 'drinks', nameEn: 'Orange Juice', weight: '0.25 л', image: null }),

  // ----- НАПИТКИ · Морс -----
  m('Домашний клюквенный морс', 'Безалкогольные', 80, 'Домашний напиток из клюквы.', { group: 'drinks', nameEn: 'Homemade Cranberry Mors', style: 'Клюквенный морс', weight: '0,325 л', composition: 'клюква, вода, сахар', image: '/menu/mors-033.jpg' }),
  m('Домашний клюквенный морс 0.2 л', 'Безалкогольные', 40, 'Натуральный, освежающий и полезный напиток.', { group: 'drinks', nameEn: 'Homemade Cranberry Juice 0.2 L', style: 'Клюквенный морс', weight: '0.2 л', composition: 'клюква, вода, сахар', image: '/menu/mors-022.jpg' }),

  // ----- ЕДА · Горячие, рыбные и мясные закуски -----
  m('Самса с говядиной', 'Горячие закуски', 240, 'Печёная самса с говяжьей начинкой.', { composition: 'Печёная самса с говяжьей начинкой.', nameEn: 'Beef Samsa', image: '' }),
  m('Самса с курицей', 'Горячие закуски', 190, 'Печёная самса с куриной начинкой.', { composition: 'Печёная самса с куриной начинкой.', nameEn: 'Chicken Samsa', image: '' }),
  m('Самса с сыром', 'Горячие закуски', 240, 'Печёная самса с сырной начинкой.', { composition: 'Печёная самса с сырной начинкой.', nameEn: 'Cheese Samsa', image: '' }),
  m('Брускетта с копчёным лососем', 'Рыбные и мясные закуски', 190, 'Поджаренный хлеб с копчёным лососем.', { composition: 'Поджаренный хлеб с копчёным лососем.', nameEn: 'Smoked Salmon Bruschetta', image: '' }),
];

// Каждый напиток — складская позиция; 1 заказанная единица = -1 бутылка или шот.
for (const d of menu.filter((x) => x.group === 'drinks')) {
  const item = { id: id(), slug: 'drink_' + d.id, name: d.name, unit: /мл$|шот/.test(String(d.weight || '')) ? 'шот' : 'бут', qty: 48, min: 24,
    supplier: d.category === 'Сидр' ? 'Cider Import' : 'Bavaria Import', alcohol: true };
  ingredients.push(item);
  d.recipe = { [item.id]: 1 };
}

// Позиции из действующего печатного меню GROT.
menu.push(
  m("Малосольные огурцы", "Фирменные маринады и соленья «Грот»", 150, '', {
    nameEn: "Lightly Salted Cucumbers", weight: "150 г", composition: "Огурцы фирменного малосольного посола GROT.", image: '' }),
  m("Маринованные помидоры черри", "Фирменные маринады и соленья «Грот»", 150, '', {
    nameEn: "Marinated Cherry Tomatoes", weight: "150 г", composition: "Помидоры черри в фирменном маринаде GROT.", image: '' }),
  m("Капуста по-грузински", "Фирменные маринады и соленья «Грот»", 150, '', {
    nameEn: "Georgian-Style Pickled Cabbage", weight: "150 г", composition: "Капуста в пряном маринаде по-грузински.", image: '' }),
  m("Виноград в маринаде", "Фирменные маринады и соленья «Грот»", 200, '', {
    nameEn: "Marinated Grapes", weight: "150 г", composition: "Виноград в фирменном маринаде GROT.", image: '' }),
  m("Груша в маринаде", "Фирменные маринады и соленья «Грот»", 200, '', {
    nameEn: "Marinated Pear", weight: "150 г", composition: "Груша в фирменном маринаде GROT.", image: '' }),
  m("Маринованные шампиньоны", "Фирменные маринады и соленья «Грот»", 200, '', {
    nameEn: "Marinated Button Mushrooms", weight: "150 г", composition: "Шампиньоны в фирменном маринаде GROT.", image: '' }),
  m("Маринованный болгарский перец", "Фирменные маринады и соленья «Грот»", 150, '', {
    nameEn: "Marinated Bell Pepper", weight: "150 г", composition: "Болгарский перец в фирменном маринаде GROT.", image: '' }),
  m("Овощной салат с редисом", "Салаты", 120, '', {
    nameEn: "Vegetable & Radish Salad", weight: "250 г", composition: "Огурцы, помидоры, редис, лук, зелень. Сметана или масло на выбор.", image: '' }),
  m("Бабагануш", "Салаты", 260, '', {
    nameEn: "Baba Ganoush", weight: "200 г", composition: "Запечённые баклажаны, тахини, чеснок, лимонный сок, оливковое масло, специи.", image: '' }),
  m("Хумус", "Салаты", 260, '', {
    nameEn: "Hummus", weight: "200 г", composition: "Нут, тахини, оливковое масло, лимонный сок, чеснок, специи.", image: '' }),
  m("Долма с рисом", "Салаты", 260, '', {
    nameEn: "Rice Dolma", weight: "200 г", composition: "Виноградные листья, рис, зелень, специи.", image: '' }),
  m("Маслины", "Салаты", 140, '', {
    nameEn: "Black Olives", weight: "100 г", composition: "Маслины.", image: '' }),
  m("Оливки", "Салаты", 140, '', {
    nameEn: "Green Olives", weight: "100 г", composition: "Оливки.", image: '' }),
  m("Мясо по-французски", "Горячие блюда", 420, '', {
    nameEn: "French-Style Baked Beef", weight: "400 г", composition: "Мясо говядины, картофель, сыр, помидор, соус, лук.", image: '' }),
  m("Бозбаш", "Супы", 350, '', {
    nameEn: "Bozbash", weight: "300 г", composition: "Нут, баранина, болгарский перец, специи.", image: '' }),
  m("Окрошка", "Супы", 250, '', {
    nameEn: "Okroshka", weight: "450 г", composition: "Говяжий язык, картофель, огурцы, яйцо, редис, квас.", image: '' }),
  m("Борщ", "Супы", 250, '', {
    nameEn: "Borscht", weight: "300 г", composition: "Мясо говядины, капуста, свёкла, морковь, болгарский перец.", image: '' }),
  m("Куриный суп", "Супы", 160, '', {
    nameEn: "Chicken Noodle Soup", weight: "300 г", composition: "Мясо курицы, лапша, картофель, морковь, лук.", image: '' }),
  m("Щи летние", "Супы", 180, '', {
    nameEn: "Summer Shchi", weight: "300 г", composition: "Мясо курицы, капуста, болгарский перец, морковь, белая фасоль.", image: '' }),
  m("Картофель отварной", "Гарниры", 80, '', {
    nameEn: "Boiled Potatoes", weight: "200 г", composition: "Отварной картофель.", image: '' }),
  m("Картофельное пюре", "Гарниры", 100, '', {
    nameEn: "Mashed Potatoes", weight: "200 г", composition: "Картофель, сливочное масло.", image: '' }),
  m("Рис", "Гарниры", 100, '', {
    nameEn: "Rice", weight: "200 г", composition: "Отварной рис.", image: '' }),
  m("Гречневая крупа", "Гарниры", 120, '', {
    nameEn: "Buckwheat Groats", weight: "200 г", composition: "Отварная гречневая крупа.", image: '' }),
  m("Капуста жареная", "Гарниры", 100, '', {
    nameEn: "Fried Cabbage", weight: "200 г", composition: "Капуста, обжаренная со специями.", image: '' }),
  m("Кукуруза отварная / запечённая на гриле", "Гарниры", 100, '', {
    nameEn: "Boiled or Grilled Corn", weight: "200 г", composition: "Отварная или запечённая на гриле кукуруза на выбор.", image: '' }),
  m("Чёрный хлеб", "Гарниры", 20, '', {
    nameEn: "Dark Bread", composition: "Порция чёрного хлеба.", image: '' }),
  m("Белый хлеб", "Гарниры", 20, '', {
    nameEn: "White Bread", composition: "Порция белого хлеба.", image: '' }),
  m("Лаваш", "Гарниры", 20, '', {
    nameEn: "Lavash", composition: "Тонкий пшеничный лаваш.", image: '' }),
  // Напитки из печатной карты добавляются без техкарт и без начальных остатков.
  // На действующем сервере складские позиции привязываются по фактическим ID.
  m('Coca-Cola', 'Безалкогольные', 50, 'Газированный напиток Coca-Cola.', {
    group: 'drinks', nameEn: 'Coca-Cola', weight: '0,25 л', image: '' }),
  m('Содовая', 'Безалкогольные', 20, 'Газированная вода.', {
    group: 'drinks', nameEn: 'Soda Water', weight: '0,33 л', image: '' }),
  m('Вода', 'Безалкогольные', 15, 'Питьевая вода.', {
    group: 'drinks', nameEn: 'Drinking Water', weight: '0,33 л', image: '' }),
  m("Sprite", "Безалкогольные", 50, 'Лимонно-лаймовый газированный напиток.', {
    group: 'drinks', nameEn: "Sprite", weight: "0,33 л", composition: "Лимонно-лаймовый газированный напиток.", image: '' }),
  m("Schweppes Lemon Soda", "Безалкогольные", 50, 'Лимонная газированная вода.', {
    group: 'drinks', nameEn: "Schweppes Lemon Soda", weight: "0,33 л", composition: "Лимонная газированная вода.", image: '' }),
  m("Red Bull (Thai)", "Безалкогольные", 50, 'Тайский энергетический напиток.', {
    group: 'drinks', nameEn: "Red Bull (Thai)", weight: "0,15 л", composition: "Тайский энергетический напиток.", image: '' }),
  m("Red Bull (Original)", "Безалкогольные", 120, 'Оригинальный энергетический напиток.', {
    group: 'drinks', nameEn: "Red Bull (Original)", weight: "0,25 л", composition: "Оригинальный энергетический напиток.", image: '' }),
  m("Томатный сок", "Безалкогольные", 50, 'Томатный сок.', {
    group: 'drinks', nameEn: "Tomato Juice", weight: "0,20 л", composition: "Томатный сок.", image: '' }),
  m("Schweppes Tonic Water", "Безалкогольные", 50, 'Газированный тоник.', {
    group: 'drinks', nameEn: "Schweppes Tonic Water", weight: "0,33 л", composition: "Газированный тоник.", image: '' }),
  m("Квас", "Безалкогольные", 150, 'Холодный квас.', {
    group: 'drinks', nameEn: "Kvass", weight: "0,4 л", composition: "Холодный квас.", image: '' }),
  m("Sanpellegrino", "Безалкогольные", 100, 'Газированная минеральная вода.', {
    group: 'drinks', nameEn: "Sanpellegrino", weight: "0,5 л", composition: "Газированная минеральная вода.", image: '' }),
  m("Sanpellegrino — гранат и апельсин", "Безалкогольные", 90, 'Газированный напиток со вкусом граната и апельсина.', {
    group: 'drinks', nameEn: "Sanpellegrino - Pomegranate & Orange", weight: "0,33 л", composition: "Газированный напиток со вкусом граната и апельсина.", image: '' }),
  m("Sanpellegrino — лимон", "Безалкогольные", 90, 'Газированный лимонный напиток.', {
    group: 'drinks', nameEn: "Sanpellegrino - Lemon", weight: "0,33 л", composition: "Газированный лимонный напиток.", image: '' }),
  m("Sanpellegrino — красный апельсин", "Безалкогольные", 90, 'Газированный напиток со вкусом красного апельсина.', {
    group: 'drinks', nameEn: "Sanpellegrino - Blood Orange", weight: "0,33 л", composition: "Газированный напиток со вкусом красного апельсина.", image: '' }),
  m("Sanpellegrino — апельсин", "Безалкогольные", 90, 'Газированный апельсиновый напиток.', {
    group: 'drinks', nameEn: "Sanpellegrino - Orange", weight: "0,33 л", composition: "Газированный апельсиновый напиток.", image: '' }),
  m("Sanpellegrino — грейпфрут", "Безалкогольные", 90, 'Газированный напиток со вкусом грейпфрута.', {
    group: 'drinks', nameEn: "Sanpellegrino - Grapefruit", weight: "0,33 л", composition: "Газированный напиток со вкусом грейпфрута.", image: '' }),
  m("Sunraysia — яблоко", "Безалкогольные", 120, 'Натуральный яблочный сок.', {
    group: 'drinks', nameEn: "Sunraysia - Apple", weight: "0,25 л", composition: "Натуральный яблочный сок.", image: '' }),
  m("Sunraysia — апельсин", "Безалкогольные", 120, 'Натуральный апельсиновый сок.', {
    group: 'drinks', nameEn: "Sunraysia - Orange", weight: "0,25 л", composition: "Натуральный апельсиновый сок.", image: '' }),
  m("Sunraysia — виноград", "Безалкогольные", 120, 'Натуральный виноградный сок.', {
    group: 'drinks', nameEn: "Sunraysia - Grape", weight: "0,25 л", composition: "Натуральный виноградный сок.", image: '' }),
  m("Sunraysia — груша", "Безалкогольные", 120, 'Натуральный грушевый сок.', {
    group: 'drinks', nameEn: "Sunraysia - Pear", weight: "0,25 л", composition: "Натуральный грушевый сок.", image: '' }),
  m("Sunraysia — манго", "Безалкогольные", 120, 'Натуральный сок манго.', {
    group: 'drinks', nameEn: "Sunraysia - Mango", weight: "0,25 л", composition: "Натуральный сок манго.", image: '' }),
  m("Bundaberg Ginger Beer 0%", "Безалкогольные", 120, 'Безалкогольный имбирный напиток.', {
    group: 'drinks', nameEn: "Bundaberg Ginger Beer 0%", weight: "0,375 л", composition: "Безалкогольный имбирный напиток.", image: '' }),
  m("Bundaberg Root Beer 0%", "Безалкогольные", 120, 'Безалкогольный газированный напиток Root Beer.', {
    group: 'drinks', nameEn: "Bundaberg Root Beer 0%", weight: "0,375 л", composition: "Безалкогольный газированный напиток Root Beer.", image: '' }),
  m("Куриные стрипсы", "Горячие закуски", 140, '', {
    nameEn: "Chicken Strips", weight: "100 г", composition: "Куриное филе, панировка, специи.", image: '' }),
  m("Кольца кальмара", "Горячие закуски", 140, '', {
    nameEn: "Calamari Rings", weight: "100 г", composition: "Кальмар, панировка, специи.", image: '' }),
  m("Креветки в панировке", "Горячие закуски", 140, '', {
    nameEn: "Breaded Shrimp", weight: "100 г", composition: "Креветки, панировка, специи.", image: '' }),
  m("Сыр коса", "Сырные закуски", 120, '', {
    nameEn: "Braided Cheese", weight: "30 г", composition: "Копчёный рассольный сыр.", image: '' }),
  m("Сыр балык", "Сырные закуски", 120, '', {
    nameEn: "Balyk Cheese", weight: "30 г", composition: "Копчёный сыр балык.", image: '' }),
  m("Бочонок копчёный «Сибирский»", "Сырные закуски", 120, '', {
    nameEn: "Siberian Smoked Cheese Barrel", weight: "30 г", composition: "Сухой копчёный сырный снек.", image: '' }),
  m("Бочонок сливочный «Сибирский» (мини)", "Сырные закуски", 120, '', {
    nameEn: "Mini Siberian Creamy Cheese Barrel", weight: "30 г", composition: "Сухой сливочный сырный снек.", image: '' }),
  m("Чипсы Pringles", "Орехи и снеки", 60, '', {
    nameEn: "Pringles Chips", composition: "Картофельные чипсы Pringles.", image: '' }),
  m("Фисташки", "Орехи и снеки", 70, '', {
    nameEn: "Pistachios", weight: "30 г", composition: "Жареные солёные фисташки.", image: '' }),
  m("Арахис", "Орехи и снеки", 20, '', {
    nameEn: "Peanuts", weight: "38 г", composition: "Жареный солёный арахис.", image: '' }),
  m("Ореховое ассорти", "Орехи и снеки", 70, '', {
    nameEn: "Mixed Nuts", weight: "40 г", composition: "Кешью, миндаль, арахис.", image: '' }),
  m("Миндаль", "Орехи и снеки", 70, '', {
    nameEn: "Almonds", weight: "35 г", composition: "Жареный солёный миндаль.", image: '' }),
  m("Солёный горох", "Орехи и снеки", 10, '', {
    nameEn: "Salted Peas", weight: "20 г", composition: "Жареный солёный горох.", image: '' }),
  m("Солёные хлебные палочки", "Орехи и снеки", 90, '', {
    nameEn: "Salted Breadsticks", weight: "50 г", composition: "Пшеничные хлебные палочки, соль.", image: '' }),
  m("Кальмар сушёный", "Рыбные и мясные закуски", 20, '', {
    nameEn: "Dried Squid", weight: "10 г", composition: "Сушёный кальмар.", image: '' }),
  m("Соломка из вяленого судака", "Рыбные и мясные закуски", 130, '', {
    nameEn: "Dried Zander Strips", weight: "50 г", composition: "Вяленый судак.", image: '' }),
  m("Соломка из вяленой щуки", "Рыбные и мясные закуски", 130, '', {
    nameEn: "Dried Pike Strips", weight: "50 г", composition: "Вяленая щука.", image: '' }),
  m('Бородинские гренки с чесноком', 'Горячие закуски', 120, '', {
    nameEn: 'Borodinsky Croutons with Garlic', composition: 'Бородинский хлеб, чеснок.', image: '' }),
  m('Chicken Bosco', 'Пицца', 300, '', {
    nameEn: 'Chicken Bosco', composition: 'Курица, грибы, сливочный соус.', image: '' }),
  m('Salmon Rosso', 'Пицца', 300, '', {
    nameEn: 'Salmon Rosso', composition: 'Лосось, сливочный сыр, руккола.', image: '' }),
  m('Beef Fire', 'Пицца', 300, '', {
    nameEn: 'Beef Fire', composition: 'Говядина, помидоры черри, пармезан.', image: '' }),
  m('Four Cheeses', 'Пицца', 300, '', {
    nameEn: 'Four Cheeses', composition: 'Моцарелла, горгонзола, пармезан, чеддер.', image: '' }),
  m('Сырные стрипсы (горячие)', 'Горячие закуски', 140, '', {
    nameEn: 'Hot Cheese Strips', composition: 'Подаются горячими.', image: '' }),
);

// Снимок сида меню — делается ДО того, как persistence заменит массив данными
// с диска. Нужен, чтобы новые позиции из кода доезжали на сервер обычным деплоем.
const MENU_SEED = menu.slice();

// Досев меню при старте: добавляет позиции, которых нет в базе (сверка по названию).
// Существующие НЕ трогает — цены и правки, сделанные владельцем в приложении,
// остаются как есть. Удаления позиций в системе нет, поэтому «воскрешения»
// удалённого блюда произойти не может.
// Позиции, переименованные на боевом сервере скриптом синхронизации:
// «имя в сиде» → «имя в базе». Без этой карты досев создал бы дубли.
const MENU_RENAMES = {
  'Домашний клюквенный морс 0.2 л': 'Домашний клюквенный морс 0.22 L',
};

/**
 * Переименования, которые делает КОД: «имя в базе» → «новое имя».
 *
 * Название — ключ, по которому досев узнаёт позицию, поэтому переименование
 * должно случиться ДО досева: иначе рядом со старой строкой появится новая
 * с тем же блюдом. Сама позиция не пересоздаётся — id сохраняется, и вся
 * история заказов, техкарта и статистика остаются привязанными к ней.
 *
 * Применяется один раз по факту: если позиции с таким именем уже нет
 * (или имя занято), шаг просто пропускается — повторный старт безопасен.
 *
 * Вес и объём из печатной карты хранятся в поле weight. Разливное пиво,
 * порции крепкого алкоголя и варианты плова сохраняют отдельные названия.
 */
const MENU_RENAME_TO = {
  'Сырные палочки': 'Сырные стрипсы (холодные)',
  "Шашлык из свинины на кости": "Антрекот",
  "Стейк сёмги (300 г)": "Стейк из сёмги на углях",
  "Жареный рис с ананасом": "Жаренный рис в ананасе",
  "Картошка фри": "Картофель фри",
  "Лепёшка": "Пита (лепёшка)",
  "Onion Rings": "Луковые кольца",
  "Свиные уши": "Копчёные свиные уши",
  "Домашняя вяленая говядина (50 г)": "Вяленая говядина",
  'Домашние ржаные гренки': 'Ржаные сухарики',
  'Шашлык из куриного филе': 'Шашлык из бедра молодого цыплёнка',
  'Шашлык из утки': 'Шашлык из филе утки',
  'Купаты из курицы и свинины': 'Купаты домашние из курицы и свинины',
  'Шашлык из свинины (200 г)': 'Шашлык из свинины',
  'Шашлык из утки (200 г)': 'Шашлык из филе утки',
  'Куриные крылышки (6 шт.)': 'Куриные крылышки на углях',
  'Куриные крылышки': 'Куриные крылышки на углях',
  'Гребешки на гриле с чесночно-сливочным соусом (150 г)': 'Гребешки на гриле с чесночно-сливочным соусом',
  'Креветки и морепродукты на горячей сковороде (400 г)': 'Креветки и морепродукты на горячей сковороде',
  'Хор Мок Талай — карри с морепродуктами в кокосе (220 г)': 'Хор Мок Талай — карри с морепродуктами в кокосе',
  'Том Ям Кунг (120 г)': 'Том Ям Кунг',
  'Пла Кунг — острый тайский салат с креветками (350 г)': 'Пла Кунг — острый тайский салат с креветками',
  'Жареный рис с ананасом (350 г)': 'Жаренный рис в ананасе',
  'Сом Там Тай (180 г)': 'Сом Там Тай',
  'Пад Тай с креветками (120 г)': 'Пад Тай с креветками',
  'Намток Кор Му — острый салат из свиной шеи (160 г)': 'Намток Кор Му — острый салат из свиной шеи',
  // В карте салат с креветками, а не с крабом — название было неверным.
  'Краб Луи': 'Салат Луи с креветками',
  // Список кухни от 2026-08-28: названия уточнены.
  'Шашлык из баранины (мякоть)': 'Шашлык из баранины',
  'Шашлык из куриного крыла': 'Шашлык из куриных крыльев',
  // Бургеры вынесены в собственный раздел и названы по-английски, как в карте.
  // Пара записей на позицию: сработает та, чьё имя найдётся в базе.
  'Smash Burger': 'Beef Smash Burger',
  'Бургер Smash с говядиной': 'Beef Smash Burger',
  'Бургер Smash с говядиной и беконом': 'Beef Smash Burger with Bacon',
  'Бургер Smash с говядиной и халапеньо': 'Beef Smash Burger with Jalapeño',
  'Бургер с говядиной и грибами': 'Beef Mushroom Burger',
  'Бургер с говядиной': 'Beef Burger',
  'Чизбургер с говядиной': 'Beef Cheeseburger',
  'Бургер с курицей и грибами': 'Chicken Mushroom Burger',
  'Бургер с курицей и халапеньо': 'Chicken Burger with Jalapeño',
  'Чизбургер с курицей': 'Chicken Cheese Burger',
  // Кухня подтвердила: единственный свиной бургер — Pulled Pork Burger.
  'Бургер со свининой': 'Pulled Pork Burger',
  'Бургер с томлёной свининой': 'Pulled Pork Burger',
  // Бренд пишется кириллицей.
  'Persha Hildiia (шот 30 мл)': 'Перша Гільдія (шот 30 мл)',
  'Persha Hildiia (бутылка 0.7 л)': 'Перша Гільдія (бутылка 0.7 л)',
  // У крепкого алкоголя формат (шот/бутылка) теперь в названии: цен две, а
  // позиция в системе хранит одну — значит и строк должно быть две.
  'Vodka ABSOLUT (1 шот)': 'Vodka ABSOLUT (шот 30 мл)',
  'Sang Som Rum (бутылка)': 'Sang Som Rum (бутылка 0.3 л)',
  // Разливное: у бутылочного те же марки, поэтому формат остаётся в названии,
  // а объём уходит в weight — как в остальном меню.
  'Paulaner Hefe Weissbier (0.5 L)': 'Paulaner Hefe Weissbier (разливное)',
  'Paulaner Dunkel (0.5 L)': 'Paulaner Dunkel Weissbier (разливное)',
  'Erdinger Dunkel (0.4 L)': 'Erdinger Dunkel (разливное)',
  'Бельгийское нефильтрованное (0.4 L)': 'Бельгийское нефильтрованное (разливное)',
  'Ирландский эль (0.4 L)': 'Ирландский эль (разливное)',
  'Жигулёвское (0.4 L)': 'Жигулёвское (разливное)',
  'Салат огурец, помидор, болгарский перец': 'Овощной салат с болгарским перцем',
  'Beef Smash Burger': 'Beef smash burger',
  'Chicken Mushroom Burger': 'Chicken mushroom burger',
  'Beef Mushroom Burger': 'Beef mushroom burger',
  'Beef Smash Burger with Bacon': 'Beef smash burger bacon',
  'Pulled Pork Burger': 'Pulled pork burger',
  'Beef Smash Burger with Jalapeño': 'Beef smash burger с халапеньо',
  'Chicken Burger with Jalapeño': 'Chicken burger с халапеньо',
  'Chicken Cheese Burger': 'Chicken cheese burger',
  'Хор Мок Талай — карри с морепродуктами в кокосе': 'Хор Мок Талай - морепродукты с карри в кокосе',
  'Кау Пад Тай — жареный рис с курицей': 'Кау Пад Тай',
  'Bitburger Beer 0.0%': 'Bitburger Beer 0.0% (безалкогольное)',
  'Домашний клюквенный морс 0.33 L': 'Домашний клюквенный морс',
  'Домашний клюквенный морс 0.33 л': 'Домашний клюквенный морс',
  'Сода': 'Содовая',
  'Соломка копчёная чечил «паутинка»': 'Соломка копчёная — чечил «Паутинка»',
  'Соломка белая чечил «паутинка»': 'Соломка белая — чечил «Паутинка»',
};

/** Переименовывает позиции по MENU_RENAME_TO. Возвращает список изменений. */
export function renameMenuItems() {
  const renamed = [];
  for (const [from, to] of Object.entries(MENU_RENAME_TO)) {
    const item = menu.find((x) => String(x.name).trim() === from);
    if (!item) continue;                                        // уже переименована
    if (menu.some((x) => String(x.name).trim() === to)) continue; // имя занято — не плодим дубль
    item.name = to;
    renamed.push(`${from} → ${to}`);
  }
  return renamed;
}

/**
 * Позиции, снятые с меню.
 *
 * Удаления позиций в системе нет СОЗНАТЕЛЬНО: заказ хранит копию названия
 * и цены, но отчёты, техкарты и статистика ссылаются на саму позицию —
 * удаление порвало бы историю. Поэтому блюдо не стирается, а становится
 * недоступным: официант его больше не пробьёт, а прошлые заказы целы.
 *
 * Применяется при каждом старте: решение о снятии живёт в коде, а не
 * в разовом клике по базе, и переживает пересоздание стенда.
 */
const MENU_RETIRED = [
  'Купаты из курицы', // сняты: остаются свиные и свинина+курица
  'Икра копчёная',
  'Соломка рыбная вяленая',
  'Erdinger Weissbier (0.4 L)', // разливной снят; бутылочный Erdinger Weissbier остаётся
  // Пиво, которого нет ни в печатной карте, ни в списке кухни от 2026-08-28.
  // Снято решением владельца 2026-08-28. Еда из того же списка (стейк сёмги,
  // утка конфи) остаётся в продаже — она просто не попала в карту.
  'Arcobrau Weissbier (0.5 L)',            // разливное
  'Weihenstephaner Original Helles',       // бутылочное; разливное с тем же именем остаётся
  'Franziskaner Weissbier',                // бутылочное; Franziskaner Dunkel остаётся
  'Guinness Draught Stout (банка)',
];

/**
 * Цены, которые задаёт КОД, а не приложение.
 *
 * Обычный досев цены не трогает — и это правильно: владелец правит их прямо
 * в кабинете, и деплой не должен затирать его работу. Но у части позиций цена
 * согласована отдельно и должна доезжать до боевой базы вместе с кодом, иначе
 * утверждённый прайс живёт в переписке, а не в приложении.
 *
 * ⚠️ ПЛАТА ЗА ЭТО: цену позиции из этого списка нельзя поменять в приложении
 * «навсегда» — следующий деплой вернёт значение отсюда. Меняя цену такой
 * позиции, меняйте её ЗДЕСЬ. Держите список коротким по этой же причине.
 */
const MENU_PRICES = {
  // Цены из действующего бумажного меню.
  'Аджапсандал': 250,
  'Цезарь': 300,
  'Стейк из сёмги на углях': 450,
  'Утка конфи': 350,
  // Цена утверждена владельцем 2026-10-20.
  'Ирландский эль (разливное)': 120,
  // Салаты — прайс утверждён владельцем 2026-08-27
  'Салат из свежей тыквы': 140,
  'Битые огурцы': 100,
  'Овощной салат с болгарским перцем': 120,
  'Витаминный': 100,
  'Нисуаз с тунцом и анчоусами': 220,
  'Вальдорф': 190,
  // Расхождения с печатной картой бара (EN, версия 2026-08) — карта старше базы.
  'Плейбой': 240,                                          // было 140
  'Салат Луи с креветками': 260,
  'Шашлык из бедра молодого цыплёнка': 250,                // было 200
  'Намток Кор Му — острый салат из свиной шеи': 240,       // было 130
  'Пад Тай с креветками': 200,                             // было 160
  'Сом Там Тай': 250,                                      // было 180
  'Пла Кунг — острый тайский салат с креветками': 280,     // было 210
  'Том Ям Кунг': 230,                                      // было 280
  'Sang Som Rum (бутылка 0.3 л)': 350,                     // было 300
  // Список кухни от 2026-08-28
  'Плов из австралийской говядины': 350,                   // было 300
  'Сырные стрипсы (холодные)': 60,
  'Krombacher Weizen': 200,
  'Krombacher Pils (разливное)': 220,
  'Paulaner Hefe Weissbier (разливное)': 260,
  'Paulaner Dunkel Weissbier (разливное)': 260,
  'Hofbräu Original Münchner Hell (разливное)': 260,
  'Paulaner Weissbier Dunkel': 240,
  'Paulaner Hefe Weissbier': 240,
  'Paulaner Münchner Hell Lager': 240,
};

/**
 * Поля, которые задаёт КОД, а не приложение: категория, вес, состав,
 * описание, английское название, стиль.
 *
 * Цену и наличие владелец правит в кабинете — их здесь нет намеренно.
 * Всё остальное приходит из карточек кухни и печатной карты, живёт в сиде
 * и должно доезжать до боевой базы деплоем: иначе состав блюда, по которому
 * официант отвечает гостю на вопрос «что внутри», навсегда останется пустым
 * у позиций, заведённых до того, как состав появился в коде.
 *
 * Фото (image) сюда не входит: картинки грузятся отдельно и затирать их
 * значением из сида нельзя.
 */
const MENU_SYNC_FIELDS = ['category', 'weight', 'composition', 'description', 'nameEn', 'style'];

/** Приводит поля из MENU_SYNC_FIELDS к значениям сида. Возвращает список изменений. */
export function syncMenuFields() {
  const seedByName = new Map(MENU_SEED.map((s) => [String(s.name).trim(), s]));
  const changed = [];
  for (const item of menu) {
    const seed = seedByName.get(String(item.name).trim());
    if (!seed) continue; // позиции, заведённой только в приложении, сид не касается
    const fields = MENU_SYNC_FIELDS.filter((f) => (item[f] ?? null) !== (seed[f] ?? null));
    if (!fields.length) continue;
    for (const f of fields) item[f] = seed[f] ?? null;
    changed.push(`${item.name}: ${fields.join(', ')}`);
  }
  return changed;
}

/** Приводит цены из списка к значениям из кода. Возвращает список изменений. */
export function enforceMenuPrices() {
  const changes = [];
  for (const item of menu) {
    const want = MENU_PRICES[String(item.name).trim()];
    if (want != null && item.price !== want) {
      changes.push(`${item.name}: ${item.price} → ${want}`);
      item.price = want;
    }
  }
  return changes;
}

export function retireMenuItems() {
  let retiredCount = 0;
  for (const item of menu) {
    if (!MENU_RETIRED.includes(String(item.name).trim())) continue;
    if (item.available !== false || item.retired !== true) retiredCount++;
    item.available = false;
    item.retired = true;
  }
  return retiredCount;
}

export function restoreMenuItems() {
  // Возвращаем разливной Dunkel, ранее снятый с продажи. После этого его
  // наличие снова управляется через стоп-лист и сохраняется при перезапуске.
  const item = menu.find((row) => row.name === 'Paulaner Dunkel Weissbier (разливное)' && row.retired === true);
  if (!item) return 0;
  delete item.retired;
  item.available = true;
  return 1;
}

export function ensureMenuItems() {
  const have = new Set(menu.map((m) => String(m.name).trim()));
  let added = 0;
  for (const s of MENU_SEED) {
    const name = String(s.name).trim();
    if (have.has(name) || have.has(MENU_RENAMES[name])) continue;
    menu.push({ ...s, id: id() });
    have.add(name);
    added++;
  }
  return added;
}

// ---------- Столы (с QR) ----------
// 8 столов в зале (number 1..8, zone 'table') + барная стойка на 8 мест
// (number 101..108, zone 'bar', отображается как «Бар 1..8»).
export const tables = [
  ...Array.from({ length: 8 }, (_, i) => ({
    id: id(), number: i + 1, zone: 'table', seats: [2, 2, 4, 4, 4, 6, 6, 4][i],
    qr: `GROT-TABLE-${i + 1}`, status: 'free',
    x: (i % 4) * 22 + 8, y: Math.floor(i / 4) * 26 + 10,
  })),
  ...Array.from({ length: 8 }, (_, i) => ({
    id: id(), number: 101 + i, zone: 'bar', seats: 1,
    qr: `GROT-BAR-${i + 1}`, status: 'free',
    x: (i % 8) * 11 + 6, y: 78,
  })),
];

// ---------- Настройки заведения ----------
// Кухня работает по графику (местное время бара). Вне графика официант может
// заказывать только напитки (бар). kitchenForceClosed — ручное закрытие сейчас.
export const settings = {
  kitchenOpen: '11:00',
  kitchenClose: '23:00',
  kitchenForceClosed: false,
  tz: 'Asia/Bangkok',
};

// ---------- Заказы ----------
// status: new -> accepted -> cooking -> ready -> handed | delivering -> delivered
export const orders = [
  { id: id(), userId: 6, items: [{ menuId: 1, name: 'Smash Burger Double', qty: 2, price: 320 }, { menuId: 7, name: 'Weissbier 0.5', qty: 2, price: 180 }],
    type: 'dinein', tableNumber: 6, total: 1000, status: 'cooking', comment: 'Без лука', createdAt: now(), waiterId: 3 },
  { id: id(), userId: 7, items: [{ menuId: 3, name: 'Шашлык из свинины', qty: 3, price: 290 }],
    type: 'delivery', address: 'Soi Buakhao 12/3, Pattaya', total: 870, status: 'new', comment: '', createdAt: now() },
];

// ---------- Бронирования ----------
export const reservations = [
  { id: id(), userId: 7, tableNumber: 9, date: '2026-06-24', time: '19:30', guests: 4, comment: 'У окна', status: 'confirmed', preorder: [{ menuId: 3, name: 'Шашлык из свинины', qty: 2, price: 290 }], createdAt: now() },
];

// ---------- События (календарь недели) ----------
export const events = [
  { id: id(), day: 'ПН', emoji: '🔥', title: 'День шашлыка',         titleEn: 'Skewer Day',          time: '18:00', description: 'Все виды шашлыка со скидкой 20%',            descriptionEn: 'All skewers 20% off', banner: 'grill', reminders: [] },
  { id: id(), day: 'ВТ', emoji: '🍺', title: 'Немецкий вечер',       titleEn: 'German Night',        time: '19:00', description: 'Дегустация немецкого пива',                   descriptionEn: 'German beer tasting', banner: 'beer', reminders: [] },
  { id: id(), day: 'СР', emoji: '🎲', title: 'Настольные игры',      titleEn: 'Board Games',         time: '19:00', description: 'Турниры и призы',                             descriptionEn: 'Tournaments & prizes', banner: 'games', reminders: [] },
  { id: id(), day: 'ЧТ', emoji: '🔥', title: 'Гриль-вечер',          titleEn: 'Grill Night',         time: '18:00', description: 'Гриль-меню и живой огонь',                    descriptionEn: 'Grill menu & live fire', banner: 'bbq', reminders: [] },
  { id: id(), day: 'ПТ', emoji: '⚽', title: 'Спорт-вечер',          titleEn: 'Sports Night',        time: '20:00', description: 'Трансляции матчей на большом экране',         descriptionEn: 'Match broadcasts on the big screen', banner: 'sport', reminders: [] },
  { id: id(), day: 'СБ', emoji: '♟', title: 'Турнир по шахматам',   titleEn: 'Chess Tournament',    time: '17:00', description: 'Регистрация открыта',                         descriptionEn: 'Registration open', banner: 'chess', reminders: [] },
  { id: id(), day: 'ВС', emoji: '🎯', title: 'Турнир по нардам',     titleEn: 'Backgammon Tournament', time: '17:00', description: 'Призовой фонд 5000 бат',                    descriptionEn: 'Prize pool 5000 THB', banner: 'backgammon', reminders: [] },
];

// ---------- Интро (управляется владельцем) ----------
export const intro = {
  badge: 'СОБЫТИЕ НЕДЕЛИ', badgeEn: 'EVENT OF THE WEEK',
  title: 'Неделя шашлыка', titleEn: 'Skewer Week',
  subtitle: 'ПН–ЧТ', subtitleEn: 'Mon–Thu',
  text: 'Специальные предложения. Доставка по Паттайе.', textEn: 'Special offers. Delivery across Pattaya.',
  cta: 'Подробнее', ctaEn: 'Learn more',
  durationMs: 3000,
};

// ---------- Акции / новости ----------
export const promos = [
  { id: id(), title: 'Скидка 20% на шашлык', text: 'Каждый понедельник', emoji: '🔥' },
  { id: id(), title: 'Немецкое пиво 2+1',    text: 'По вторникам',       emoji: '🍺' },
];
export const news = [
  { id: id(), title: 'Открыли летнюю террасу', titleEn: 'Summer terrace now open', date: '2026-06-20', text: 'Теперь +20 мест на свежем воздухе.', textEn: 'Now +20 seats outdoors.' },
  { id: id(), title: 'Новинка: Гриль-бургер острый', titleEn: 'New: Spicy Grill Burger', date: '2026-06-22', text: 'Попробуйте новинку недели.', textEn: "Try this week's new item." },
];

// ---------- Вызовы официанта / запросы счёта ----------
export const calls = []; // { id, tableNumber, type:'waiter'|'bill', status:'open'|'done', createdAt }

// ---------- Push-уведомления (in-app очередь) ----------
export const notifications = []; // { id, userId, role, text, key, data, createdAt, read }

// Необязательный хук для реальной доставки (Web Push). Ставится из server.js.
export const hooks = { onNotify: null };

// text — русский фолбэк (Web Push / старые клиенты). key+data — для перевода на клиенте (i18n).
export const pushNotify = ({ userId = null, role = null, text, key = null, data = null }) => {
  const n = { id: id(), userId, role, text, key, data, createdAt: now(), read: false };
  notifications.push(n);
  if (hooks.onNotify) { try { hooks.onNotify(n); } catch {} }
  return n;
};

// ---------- Рассылки ----------
export const broadcasts = []; // { id, segment, text, createdAt }

// Доступ к счётчику id для слоя персистентности (persistence.js)
export const dumpId = () => _id;
export const loadId = (v) => { if (typeof v === 'number' && v > _id) _id = v; };

export { id, now };
