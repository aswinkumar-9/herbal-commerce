// Every word the website shows, in English (ADR 0039). Pages never write
// their own words: they take them from here, so other languages can come
// later as files like this one.
export const text = {
  shop: {
    // The shop's name, chosen by the owner on 2026-12-23 (ADR 0058).
    name: 'Herbal Dot',
  },
  skipLink: 'Skip to content',
  // Read out while the next page is on its way.
  pageLoading: 'Loading the page',
  nav: {
    label: 'Main',
    phoneLabel: 'Main, on a phone',
    menu: 'Menu',
    home: 'Home',
    shop: 'Shop',
    signIn: 'Sign in',
    account: 'Account',
    cart: 'Cart',
    orders: 'Orders',
    // The menu's cart, read out with what it holds (part 14C).
    cartHolding: (packs: number) =>
      packs === 1 ? 'Cart, 1 pack' : `Cart, ${packs} packs`,
  },
  theme: {
    label: 'Theme',
    system: 'Auto',
    light: 'Light',
    dark: 'Dark',
  },
  footer: {
    label: 'About the shop',
    prices: 'Prices include GST.',
    delivery: 'We deliver across India.',
    policies: 'The shop’s policies',
  },
  // Installing the shop as an app (part 21), at the foot of every page. An
  // iPhone or iPad adds it from the browser's Share menu.
  install: {
    button: 'Install the app',
    share: 'Open your browser’s Share menu.',
    add: 'Choose Add to Home Screen, then Add.',
  },
  // Offline (part 21): the offline page, the note on a page the service
  // worker kept, and the note that a new version is ready.
  offline: {
    title: 'You’re offline',
    heading: 'You’re offline',
    body: 'This page needs the internet. Pages you have opened before may still open, but the cart, checkout and your account always need it.',
    retry: 'Try again',
    kept: (when: string) =>
      `You’re offline, so this is the page as it was on ${when}. Prices may have changed.`,
    updated: 'A new version of the shop is ready.',
    refresh: 'Refresh',
    hide: 'Hide this note',
  },
  // The home page (part 14A): calm and premium, by the owner's choice, and
  // only what is true of the shop (2026-11-20): its own fields and makers,
  // made in India, AYUSH licensed Ayurveda, tested in a lab; prices with
  // GST; delivery free from ₹499 and ₹49 below it, across India; paid
  // online; cancelling until it ships, with the money back in full; at
  // least six months before a pack expires.
  home: {
    title: 'Herbs from our own fields',
    description:
      'Herbs grown on our own fields, tested in a lab and made in India. Prices include GST, and delivery is free from ₹499.',
    previewAlt:
      'Fresh herbs, saffron and amber jars on a wooden table in morning light.',
    hero: {
      // Broken where the thought breaks.
      // Two lines of at most 680 px at 60 px (648 and 494 in Poppins).
      heading: ['Herbs from our fields,', 'made with care.'],
      body: 'Grown on our own fields and tested in a lab before they reach you. Prices include GST, and delivery is free from ₹499.',
      cta: 'Shop the herbs',
      proof: ['Made in India', 'AYUSH licensed Ayurveda', 'Tested in a lab'],
    },
    promises: {
      heading: 'What you can count on',
      items: [
        {
          title: 'From our own fields',
          body: 'We grow and make what we sell, so we know where every herb begins.',
        },
        {
          title: 'Tested in a lab',
          body: 'Every batch is tested before it is sold.',
        },
        {
          title: 'Licensed and labelled',
          body: 'Our Ayurvedic medicines carry an AYUSH licence, and every product shows its licence and its maker.',
        },
        {
          title: 'Six months or more',
          body: 'Every pack we send has at least six months before it expires.',
        },
      ],
    },
    tagline: [
      'Grown slowly in our fields,',
      'tested with care,',
      'and sent to your home.',
    ],
    fields: {
      heading: 'Grown where we can see it',
      body: 'Our herbs grow on our own fields in India, and we make and pack them ourselves.',
      alt: 'Two people sharing saffron tea on a terrace above fields of saffron flowers and herbs, at sunrise.',
    },
    steps: {
      heading: 'How it works',
      items: [
        {
          title: 'Choose your herbs',
          body: 'Browse by category, or search by name.',
        },
        {
          title: 'Pay online',
          body: 'With UPI, a card or net banking, through Razorpay.',
        },
        {
          title: 'We pack and send',
          body: 'An email tells you each step, until it reaches your door anywhere in India.',
        },
      ],
    },
    categories: {
      heading: 'Shop by category',
      empty: 'The shop is being stocked. Please come back soon.',
    },
    questions: {
      heading: 'Questions',
      items: [
        {
          question: 'Where do you deliver?',
          answer: 'Anywhere in India.',
        },
        {
          question: 'How much is delivery?',
          answer:
            'Free on orders of ₹499 or more. Below that, delivery is ₹49.',
        },
        {
          question: 'How do I pay?',
          answer:
            'Online, through Razorpay: with UPI, a card, net banking or a wallet. We don’t take cash on delivery for now.',
        },
        {
          question: 'Can I cancel an order?',
          answer:
            'Yes, until it ships. If you have paid, the payment goes back to you in full.',
        },
        {
          question: 'How long will my herbs keep?',
          answer:
            'Every pack we send has at least six months before it expires.',
        },
        {
          question: 'Do prices include GST?',
          answer: 'Yes. Every price you see includes GST, in whole rupees.',
        },
        {
          question: 'Are your products licensed?',
          answer:
            'Yes. Each product’s page shows its licence number and its maker’s name and address. Our Ayurvedic medicines carry an AYUSH licence.',
        },
      ],
    },
    closing: {
      heading: 'Find the herbs that suit you',
      cta: 'Shop the herbs',
    },
  },
  // A product as a card in a list, and its price: the lowest of its packs
  // on sale, in whole rupees with GST.
  card: {
    from: (price: string) => `From ${price}`,
    notOnSale: 'Not on sale yet',
    outOfStock: 'Out of stock',
  },
  // The shop: every product, searched by words, filtered and sorted.
  shopPage: {
    title: 'Shop',
    resultsTitle: (words: string) => `Results for “${words}”`,
    description:
      'All our herbs, grown on our own fields and tested in a lab. Prices include GST, and delivery is free from ₹499.',
    heading: 'The shop',
    search: {
      label: 'Search the shop',
      placeholder: 'Search by name',
      submit: 'Search',
    },
    filters: {
      summary: 'Filters',
      inUse: (count: number) => `${count} in use`,
      category: 'Category',
      allCategories: 'All categories',
      // A top category with subcategories, as the list offers it whole.
      allIn: (name: string) => `All ${name}`,
      brand: 'Brand',
      allBrands: 'All brands',
      type: 'Type',
      allTypes: 'All types',
      min: 'Lowest price in rupees',
      max: 'Highest price in rupees',
      apply: 'Show results',
      chipsLabel: 'Filters in use',
      remove: (name: string) => `Remove ${name}`,
      clear: 'Clear filters',
    },
    types: {
      'ayurvedic-medicine': 'Ayurvedic medicine',
      'food-or-supplement': 'Food or supplement',
      cosmetic: 'Cosmetic',
    },
    priceRange: (min?: string, max?: string) =>
      min && max ? `${min} to ${max}` : min ? `From ${min}` : `Up to ${max}`,
    sort: {
      label: 'Sort by',
      apply: 'Sort',
      relevance: 'Best match',
      'price-asc': 'Price, low to high',
      'price-desc': 'Price, high to low',
      name: 'Name, A to Z',
    },
    found: (count: number) => (count === 1 ? '1 product' : `${count} products`),
    foundFor: (count: number, words: string) =>
      `${count === 1 ? '1 product' : `${count} products`} for “${words}”`,
    loading: 'Finding products',
    none: 'Nothing matches your search.',
    noneHint: 'Try fewer words or another spelling, or clear the filters.',
    seeAll: 'See all products',
    stocking: 'The shop is being stocked. Please come back soon.',
    beyond: 'There are no more products to show here.',
    firstPage: 'Back to the first page',
    pages: {
      label: 'Pages',
      previous: 'Previous page',
      next: 'Next page',
      at: (page: number, of: number) => `Page ${page} of ${of}`,
    },
    problems: {
      short: 'Type at least 2 characters to search.',
      long: 'Search with at most 100 characters.',
      price: 'Give a price in whole rupees, like 499.',
      range: 'The highest price is below the lowest.',
    },
  },
  // A category's page: its products, in the order staff chose.
  categoryPage: {
    // When staff gave the category no description: no claim, only facts.
    description: (name: string) =>
      `${name} at Herbal Dot. Prices include GST, and delivery is free from ₹499.`,
    trail: 'You are here',
    empty: 'Nothing here yet. Please come back soon.',
    more: 'Show more',
    shown: (count: number) =>
      count === 1 ? '1 more product shown' : `${count} more products shown`,
    start: 'Back to the start',
    // A top category's page (part 15B): the links to its subcategories,
    // and the way from a few of one's products to all of them.
    subcategories: (name: string) => `Sections of ${name}`,
    seeAll: (name: string) => `See all ${name}`,
  },
  // What every account form says about its fields (part 14B). The API
  // checks them again; these say it beside the field first.
  forms: {
    email: 'Email address',
    showPassword: 'Show password',
    emailMissing: 'Enter your email address.',
    emailWrong: 'Enter an email address like name@example.com.',
    passwordMissing: 'Enter your password.',
    passwordLong: 'A password has at most 128 characters.',
    newPasswordMissing: 'Choose a password.',
    newPasswordShort: 'Choose a password with at least 10 characters.',
    newPasswordHint: 'At least 10 characters.',
    nameMissing: 'Enter your name.',
    nameLong: 'A name has at most 100 characters.',
    tooMany: (wait: string) =>
      `Too many tries. Please wait ${wait} and try again.`,
    minutes: (count: number) => (count === 1 ? '1 minute' : `${count} minutes`),
    seconds: (count: number) => (count === 1 ? '1 second' : `${count} seconds`),
  },
  // The cart (part 14C, ADR 0042): today's prices, and whether each line
  // can be bought now. Delivery and the order's total come at checkout.
  cart: {
    title: 'Your cart',
    description: 'The herbs in your Herbal Dot cart.',
    empty: 'Your cart is empty.',
    emptyHint: 'Choose a pack size on any product page to add it here.',
    browse: 'See all products',
    lines: 'In your cart',
    each: (price: string) => `${price} each`,
    packs: (count: number) => (count === 1 ? '1 pack' : `${count} packs`),
    // What each line's buttons are read out as: their sign or word, then
    // which line.
    fewer: (which: string) => `One pack fewer, ${which}`,
    more: (which: string) => `One pack more, ${which}`,
    remove: 'Remove',
    removeFor: (which: string) => `Remove, ${which}`,
    removing: 'Removing',
    status: {
      OUT_OF_STOCK: 'Out of stock just now, so it is not counted below.',
      OFF_SALE:
        'No longer sold, so it is not counted below. You can remove it.',
    },
    summary: {
      heading: 'Summary',
      packs: (count: number) =>
        count === 1 ? '1 pack to order' : `${count} packs to order`,
      mrp: 'At MRP',
      save: 'You save',
      subtotal: 'Subtotal',
      delivery:
        'Delivery is free on orders of ₹499 or more, and ₹49 below that. Checkout adds it.',
      gst: 'Prices include GST.',
      checkout: 'Go to checkout',
      // While a line can't be bought: the API would refuse the order.
      fixFirst:
        'Remove the packs that can’t be bought now, and you can check out.',
    },
    saved: {
      packs: (which: string, packs: string) => `${which}: now ${packs}.`,
      removed: (which: string) => `Removed ${which}.`,
    },
    problems: {
      stock: 'That pack size is out of stock, so no more can be added.',
      full: 'That is the most for one product: 4 packs, all sizes together.',
      gone: 'That pack size is no longer sold. You can remove it.',
      resting:
        'We could not change your cart just now. Please try again in a minute.',
    },
  },
  // Checkout (part 14C, ADR 0042): where it goes, what it costs as the API
  // prices it, and placing the order.
  checkout: {
    title: 'Checkout',
    description: 'Choose where your order goes, and place it.',
    address: {
      title: 'Delivery address',
      add: 'Add an address',
      none: 'Add a delivery address, and your order can go there.',
      phone: (phone: string) => `Phone ${phone}`,
    },
    order: {
      title: 'Your order',
      packs: (count: number, price: string) =>
        count === 1 ? `1 pack at ${price}` : `${count} packs at ${price} each`,
      items: 'Items',
      delivery: 'Delivery',
      free: 'Free',
      total: 'Total',
      gst: (amount: string) =>
        `Prices include GST: ${amount} of the items is GST.`,
    },
    place: 'Place order',
    placing: 'Placing your order',
    hold: 'Placing it holds your packs for 15 minutes while you pay.',
    back: 'Back to your cart',
    // With 3 orders waiting for payment: where to pay or cancel one (14D).
    toOrders: 'See your orders',
    backToCheckout: 'Back to checkout',
    problems: {
      empty: 'Your cart is empty, so there is nothing to order.',
      unavailable:
        'Some packs in your cart can’t be ordered now. Change or remove them in your cart first.',
      changed:
        'The total has changed since this page opened. Please check the new total, then place your order again.',
      tooMany:
        'You have 3 orders waiting for payment. Pay for one or cancel it first, or wait: an order not paid within 15 minutes ends by itself.',
      stock:
        'Some packs ran out while you were here. Please change them in your cart.',
      address: 'That address is no longer saved. Please choose another.',
      resting:
        'We could not place your order just now. Please try again in a minute.',
    },
  },
  // The customer's orders, the newest first (part 14D).
  orders: {
    title: 'Your orders',
    description: 'Your Herbal Dot orders.',
    intro: 'The newest first. Open one to see where it stands.',
    // What is in it at a glance: its first product, and how many others.
    what: (first: string, more: number) =>
      more === 0 ? first : `${first} and ${more} more`,
    // Said after it to a screen reader, so each link is told apart.
    which: (reference: string) => `, order ${reference}`,
    placed: (day: string) => `Placed on ${day}`,
    status: {
      PENDING_PAYMENT: 'Waiting for payment',
      HOLD_OVER: 'Time to pay is over',
      PAID: 'Paid',
      PACKED: 'Packed',
      SHIPPED: 'On its way',
      DELIVERED: 'Delivered',
      CANCELLED: 'Cancelled',
      EXPIRED: 'Not paid in time',
    },
    payBy: (time: string) => `Pay by ${time}`,
    empty: 'You have not placed an order yet.',
    emptyHint: 'Your orders show here once you place one.',
    shop: 'Go to the shop',
    more: 'Show more orders',
    shown: (count: number) =>
      count === 1 ? '1 more order shown.' : `${count} more orders shown.`,
    // A later page, opened as a page of its own.
    start: 'Back to your newest orders',
    noMore: 'There are no more orders to show.',
  },
  // One of the customer's orders (part 14C), with its history and
  // cancelling (part 14D).
  order: {
    title: (reference: string) => `Order ${reference}`,
    description: 'Your Herbal Dot order.',
    reference: 'Quote this reference if you contact us.',
    allOrders: 'All your orders',
    status: {
      PENDING_PAYMENT: (until: string) =>
        `Waiting for payment. Your packs are held until ${until}.`,
      PAID: 'Paid. We will pack it next.',
      PACKED: 'Packed, and ready for the courier.',
      SHIPPED: 'On its way with the courier.',
      DELIVERED: 'Delivered.',
      CANCELLED: 'Cancelled.',
      EXPIRED:
        'Not paid in time, so it was not sent. Its packs went back on sale.',
    },
    items: 'What you ordered',
    deliverTo: 'Delivering to',
    // Asking about this order (part 18A, ADR 0054).
    help: {
      title: 'Help with this order',
      intro: 'Ask us, and follow the answer in your help requests.',
      ask: 'Ask about this order',
    },
    // Its history, step by step (part 14D), and the courier once shipped.
    history: {
      heading: 'History',
      steps: {
        placed: 'Placed',
        paid: 'Paid',
        packed: 'Packed',
        shipped: 'Shipped',
        delivered: 'Delivered',
        cancelled: 'Cancelled',
        expired: 'Not paid in time',
      },
      notYet: 'Not yet',
      courier: 'Courier',
      tracking: 'Tracking number',
      trackingHint: 'Use it on the courier’s website to follow your parcel.',
      copy: 'Copy',
      copied: 'Copied',
      // The button read out, starting with the word it shows.
      copyFull: 'Copy tracking number',
      copiedFull: 'Copied tracking number',
      saidCopied: 'Tracking number copied.',
      notCopied: 'Could not copy it. Select the number to copy it yourself.',
    },
    // Cancelling, until it ships (part 14D): asked once more first.
    cancel: {
      heading: 'Cancel this order',
      intro: {
        waiting: 'Changed your mind? Cancel it, and its packs go back on sale.',
        paid: (amount: string) =>
          `You can cancel it until it ships. Your ${amount} then comes back to you in full.`,
      },
      ask: 'Cancel order',
      title: (reference: string) => `Cancel order ${reference}?`,
      body: {
        waiting: 'It will not be sent, and it can no longer be paid for.',
        paid: (amount: string) =>
          `It will not be sent, and your ${amount} goes back to you in full.`,
      },
      confirm: 'Yes, cancel it',
      cancelling: 'Cancelling',
      keep: 'Keep the order',
      done: 'Your order is cancelled.',
      problems: {
        late: 'This order can no longer be cancelled. It may have shipped a moment ago.',
        resting:
          'We could not cancel your order just now. Please try again in a minute.',
      },
    },
    // Paying on Razorpay's own page (ADR 0042).
    pay: {
      button: (amount: string) => `Pay ${amount}`,
      opening: 'Opening Razorpay',
      how: 'You pay on Razorpay’s page, then come back here.',
      over: 'The time to pay for this order is over, so its packs are going back on sale. You can order them again.',
      shop: 'Go to the shop',
      problems: {
        changed:
          'This order changed a moment ago. Refresh the page to see where it stands.',
        resting:
          'Payments are not available right now. Please try again in a minute.',
      },
    },
    // Back from Razorpay's page, when the order alone doesn't say what
    // happened.
    returned: {
      cancelled: 'You left Razorpay’s page before paying. You can pay below.',
      failed: 'The payment did not go through. You can try again below.',
      checking:
        'Razorpay has not confirmed your payment yet. Look at this page again in a minute, before paying again.',
      unverified:
        'We could not verify that payment. If it went through, this page will show it once Razorpay tells us.',
    },
    // A payment going back to the customer, always in full.
    refunds: {
      heading: 'Money going back',
      reason: {
        ORDER_EXPIRED:
          'Your payment came after the time to pay was over, when there was no longer enough stock.',
        ORDER_CANCELLED: 'Your payment came after the order was cancelled.',
        ALREADY_PAID:
          'This order was paid twice, so the second payment goes back.',
        CANCELLED_BY_CUSTOMER: 'You cancelled the order.',
        CANCELLED_BY_STAFF: 'We cancelled the order.',
        RETURNED: 'For the packs you returned.',
      } as Record<string, string>,
      coming: (amount: string) => `${amount} is on its way back to you.`,
      back: (amount: string) => `${amount} is back with you.`,
      byHand: (amount: string) =>
        `${amount} could not be given back by itself. Our team has been told, and gives it back by hand.`,
    },
    // Its returns (part 16A, ADR 0050): packs asked back within 7 days of
    // delivery, and the way to ask while days and packs are left.
    returns: {
      heading: 'Returns',
      intro: (until: string) =>
        `Did a pack arrive damaged, is it not what you ordered, or is it past its date? You can ask to send it back until ${until}.`,
      ask: 'Return packs',
      // Just asked, on the return page.
      done: (reference: string) =>
        `We have your return request ${reference}. Our team will check it.`,
      title: (reference: string) => `Return ${reference}`,
      line: (packs: number, name: string) =>
        packs === 1 ? `1 pack of ${name}` : `${packs} packs of ${name}`,
      reason: {
        DAMAGED: 'It arrived damaged.',
        WRONG_ITEM: 'It is not what was ordered.',
        EXPIRED: 'It was past its date when it arrived.',
      },
      photos: (count: number) =>
        count === 1 ? '1 photo sent' : `${count} photos sent`,
      note: 'Your note',
      // Where it stands (part 16B, ADR 0051). Once the money is sent back,
      // the refund's own words say where it is.
      status: {
        REQUESTED:
          'Asked. If our team accepts it, we book a courier to collect the packs, and your money for them comes back once they arrive.',
        ACCEPTED:
          'Accepted. We are booking a courier to collect the packs from your delivery address, and we will email you once it is booked.',
        REFUSED: 'Our team could not accept this return.',
        PICKUP_BOOKED:
          'A courier is booked to collect the packs from your delivery address. Please keep them ready.',
        RECEIVED:
          'The packs reached us and were checked. Your money for those that arrived comes back soon.',
      },
      nothingArrived:
        'No pack of this return reached us, so no money comes back for it. Please contact us if you think this is wrong.',
      why: 'Why',
      ourNote: 'Our note',
      // What arrived of a line, once the parcel was checked.
      arrived: (arrived: number, asked: number) =>
        arrived === asked
          ? asked === 1
            ? 'It arrived.'
            : 'All arrived.'
          : arrived === 0
            ? asked === 1
              ? 'It did not arrive.'
              : 'None arrived.'
            : `Only ${arrived} arrived.`,
      withDelivery: (amount: string) =>
        `It includes the ${amount} delivery charge, as every pack of the order came back.`,
      stepsOf: (reference: string) => `Steps of return ${reference}`,
      steps: {
        accepted: 'Accepted',
        refused: 'Not accepted',
        pickupBooked: 'Courier booked',
        arrived: 'Arrived and checked',
        refunded: 'Money sent back',
      },
    },
  },
  // Asking to send packs of a delivered order back (part 16A, ADR 0050):
  // which packs, why, what is wrong, and 1 to 3 photos of it.
  returnPage: {
    title: (reference: string) => `Return packs of order ${reference}`,
    description: 'Ask to send packs of your Herbal Dot order back.',
    intro: (until: string) =>
      `Packs that arrived damaged, are not what you ordered, or are past their date can be sent back until ${until}. Our team checks your request, then books a courier to collect them. Your money for them comes back once they arrive.`,
    back: (reference: string) => `Back to order ${reference}`,
    packs: {
      legend: 'Which packs?',
      label: 'Packs to return',
      none: 'None',
      count: (count: number) => (count === 1 ? '1 pack' : `${count} packs`),
      delivered: (count: number) =>
        count === 1 ? '1 pack delivered' : `${count} packs delivered`,
      left: (left: number, delivered: number) =>
        `${left} of ${delivered} can still be returned`,
    },
    reason: {
      legend: 'Why?',
      DAMAGED: {
        label: 'It arrived damaged',
        hint: 'Broken, crushed or leaking.',
      },
      WRONG_ITEM: {
        label: 'It is not what I ordered',
        hint: 'A different product or pack size.',
      },
      EXPIRED: {
        label: 'It is past its date',
        hint: 'Its expiry date had passed when it arrived.',
      },
    },
    note: {
      label: 'What is wrong?',
      hint: 'Tell us what you found, such as which pack is broken and how. At most 1,000 characters.',
    },
    photos: {
      label: 'Photos',
      hint: '1 to 3 photos of what is wrong, such as the broken seal or the date on the pack. JPEG, PNG or WebP, up to 10 MB each.',
      kept: 'Photos already added',
      keptHint: 'Untick a photo to leave it out.',
      more: 'Add more photos',
      // A preview's description, read out.
      preview: (place: number, name: string) => `Photo ${place}: ${name}`,
      unnamed: (place: number) => `Photo ${place}`,
    },
    send: 'Ask to return',
    sending: 'Sending',
    slow: 'Sending photos can take a minute on a slow connection.',
    // Why packs of the order can no longer be asked back.
    closed: {
      notDelivered: 'Only a delivered order can be returned.',
      over: 'The 7 days to return packs of this order are over.',
      full: 'This order has 10 returns, the most it can have.',
      allAsked: 'Every pack of this order has been asked back already.',
    },
    problems: {
      packs: 'Choose at least one pack to return.',
      reason: 'Choose why you are returning it.',
      note: 'Tell us what is wrong.',
      noteLong: 'Write at most 1,000 characters.',
      photos: 'Add at least one photo of what is wrong.',
      tooManyPhotos: 'Add at most 3 photos.',
      photoType: (name: string) => `${name} is not a JPEG, PNG or WebP photo.`,
      photoLarge: (name: string) => `${name} is over 10 MB.`,
      photoHuge: (name: string) =>
        `${name} has too many pixels. A photo may have at most 250 megapixels.`,
      photoUnreadable: (name: string) =>
        `${name} could not be read. It may be damaged.`,
      photoRefused: (name: string) =>
        `${name} could not be added. Please try another photo.`,
      photosGone:
        'Your photos were not found. Photos not sent are kept for an hour only. Please add them again.',
      waiting:
        'Too many photos of this order are waiting to be sent. Send the return with the photos already added, or try again in an hour.',
      changed:
        'This order changed a moment ago. Look at what can still be returned, then try again.',
      busy: 'Many photos are being sent right now. Please try again in a minute.',
      unreadable: 'Your form could not be read. Please try again.',
      resting:
        'We could not send your request just now. Please try again in a minute.',
    },
  },
  // Signing in (part 14B, ADR 0041). One answer for a wrong email or
  // password, as the API gives (ADR 0007).
  signIn: {
    title: 'Sign in',
    description: 'Sign in to your Herbal Dot account.',
    intro: 'Welcome back. Sign in to see your account.',
    forPage: 'Sign in to see that page.',
    // Coming from "Add to cart" on a product page (part 14C).
    forCart: 'Sign in to add it to your cart. We will add it as you come back.',
    // After a session ended on purpose, said above the form.
    ended: {
      password:
        'Your password is changed, and you are signed out on every device. Sign in with the new password.',
      everywhere: 'You are signed out on every device.',
      deleted:
        'Your account is deleted, and we sent a last email to say so. You can sign up again with the same email at any time.',
    },
    password: 'Password',
    submit: 'Sign in',
    submitting: 'Signing in',
    forgot: 'Forgot your password?',
    newHere: 'New here?',
    createAccount: 'Create an account',
    sendAgain: 'Send the link again',
    problems: {
      wrong:
        'The email address or the password is not right. Please check them and try again.',
      unconfirmed:
        'Signed up recently? Confirm your email address first, with the link we sent you.',
      closed: 'This account is closed. To ask about it, see Contact us.',
      resting:
        'We could not sign you in just now. Please try again in a minute.',
    },
  },
  // Creating an account (part 14B). The answer is the same whether or not
  // the address has an account already, as the API's is (ADR 0007).
  signUp: {
    title: 'Create an account',
    description: 'Create your Herbal Dot account.',
    intro:
      'It takes a minute. We will send you a link to confirm your email address.',
    name: 'Your name',
    password: 'Password',
    agree: {
      before: 'By creating an account, you agree to the ',
      between: ' and the ',
      after: '.',
    },
    submit: 'Create account',
    submitting: 'Creating your account',
    haveOne: 'Have an account already?',
    signIn: 'Sign in',
    sent: {
      title: 'Check your inbox',
      body: (email: string) =>
        `We have sent a message to ${email}. Open it to finish.`,
      lasts: 'The link in it lasts 24 hours.',
      nothing: 'Nothing after a few minutes? Look in your spam folder, or',
      sendAgain: 'send the link again',
    },
    problems: {
      resting:
        'We could not create your account just now. Please try again in a minute.',
    },
  },
  // Confirming the email address, from the link in the email (part 14B).
  // Opening the link only shows a button: a mail scanner that opens every
  // link can't use it up.
  verifyEmail: {
    title: 'Confirm your email address',
    description: 'Confirm the email address of your Herbal Dot account.',
    intro: 'One more step: confirm that this email address is yours.',
    confirm: 'Confirm my email address',
    confirming: 'Confirming',
    confirmed: {
      title: 'Your email address is confirmed',
      body: 'Thank you. You can sign in now.',
      signIn: 'Sign in',
    },
    failed:
      'This link has expired or has been used already. A link lasts 24 hours and works once.',
    broken:
      'This link is not complete. Copy the whole link from the email, or ask for a new one below.',
    resend: {
      title: 'Send the link again',
      intro:
        'Enter the email address you signed up with, and we will send a new link to confirm it.',
      submit: 'Send the link',
      submitting: 'Sending',
      sent: (email: string) =>
        `If ${email} is waiting to be confirmed, we have sent it a new link. It lasts 24 hours.`,
    },
    problems: {
      resting: 'We could not do that just now. Please try again in a minute.',
    },
  },
  // Forgot password, and choosing a new one from the emailed link (part
  // 14B). The same answer whether or not the address has an account.
  forgotPassword: {
    title: 'Forgot your password?',
    description: 'Choose a new password for your Herbal Dot account.',
    intro:
      'Enter the email address of your account, and we will send you a link to choose a new password.',
    submit: 'Send the link',
    submitting: 'Sending',
    sent: {
      title: 'Check your inbox',
      body: (email: string) =>
        `If ${email} has an account, we have sent it a link to choose a new password.`,
      lasts: 'The link lasts 30 minutes and works once.',
    },
    back: 'Back to sign in',
    problems: {
      resting:
        'We could not send the link just now. Please try again in a minute.',
    },
  },
  resetPassword: {
    title: 'Choose a new password',
    description: 'Choose a new password for your Herbal Dot account.',
    intro:
      'Once it is saved, every device signed in to your account is signed out.',
    password: 'New password',
    submit: 'Save the new password',
    submitting: 'Saving',
    changed: {
      title: 'Your password is changed',
      body: 'Please sign in with your new password.',
      signIn: 'Sign in',
    },
    failed:
      'This link has expired or has been used already. A link lasts 30 minutes and works once.',
    broken:
      'This link is not complete. Copy the whole link from the email, or ask for a new one.',
    askAgain: 'Ask for a new link',
    problems: {
      resting:
        'We could not change your password just now. Please try again in a minute.',
    },
  },
  // The customer's own page (part 14B). More comes with the account's
  // details and addresses.
  account: {
    title: 'Your account',
    description: 'Your Herbal Dot account.',
    // The way to the customer's orders (part 14D).
    orders: {
      title: 'Your orders',
      intro: 'See where each order stands, and pay for one waiting.',
      see: 'See your orders',
    },
    // The way to the customer's help requests (part 18A, ADR 0054).
    support: {
      title: 'Help',
      intro:
        'Ask us about an order, a payment, a product or your account, and follow the answers here.',
      see: 'Your help requests',
    },
    details: {
      title: 'Your details',
      name: 'Your name',
      email: 'Email address',
      save: 'Save name',
      saving: 'Saving',
    },
    addresses: {
      title: 'Delivery addresses',
      intro: 'Keep up to 10. The default one comes first.',
      none: 'No delivery addresses saved yet.',
      isDefault: 'Default',
      phone: (phone: string) => `Phone ${phone}`,
      edit: 'Edit',
      makeDefault: 'Make default',
      // Read out, as there may be several alike.
      editFor: (who: string) => `Edit the address for ${who}`,
      makeDefaultFor: (who: string) => `Make default, the address for ${who}`,
      add: 'Add an address',
      full: 'You have 10 addresses, the most we keep. Remove one to add another.',
    },
    password: {
      title: 'Password',
      intro: 'Changing it signs you out on every device, this one too.',
      change: 'Change password',
    },
    signingOut: {
      title: 'Signing out',
      intro:
        'Sign out everywhere if you used a shared computer or lost a phone.',
      signOut: 'Sign out',
      signingOut: 'Signing out',
      everywhere: 'Sign out everywhere',
    },
    // Deleting the account (part 17B, ADR 0053).
    deleting: {
      title: 'Delete your account',
      intro:
        'We erase your name, email, password, saved addresses, cart and help requests. Your orders are kept for the tax records.',
      delete: 'Delete my account',
    },
    // What was just done, said at the top of the page.
    saved: {
      name: 'Your name is saved.',
      default: 'Your default address is changed.',
      added: 'The address is added.',
      address: 'The address is saved.',
      removed: 'The address is removed.',
    },
    problems: {
      name: 'We could not save your name just now. Please try again in a minute.',
      default:
        'We could not change your default address just now. Please try again in a minute.',
      gone: 'That address is no longer saved.',
      everywhere:
        'We could not sign you out everywhere just now. Please try again in a minute.',
    },
  },
  // Adding or changing a delivery address (part 14B), by the API's rules.
  address: {
    newTitle: 'Add an address',
    editTitle: 'Edit address',
    description: 'A delivery address in your Herbal Dot account.',
    intro: 'Where we deliver, anywhere in India.',
    fullName: 'Full name',
    phone: 'Mobile number',
    phoneHint: '10 digits, for the courier.',
    line1: 'House number and street',
    line2: 'Area or landmark (optional)',
    city: 'City or town',
    state: 'State or union territory',
    chooseState: 'Choose one',
    pincode: 'PIN code',
    makeDefault: 'Make this my default address',
    firstIsDefault: 'Your first address is your default.',
    isDefault: 'This is your default address.',
    add: 'Add address',
    adding: 'Adding',
    save: 'Save address',
    saving: 'Saving',
    back: 'Back to your account',
    full: 'You have 10 addresses, the most we keep. Remove one to add another.',
    remove: {
      ask: 'Remove this address',
      title: 'Remove this address?',
      body: (name: string, line1: string) =>
        `The address for ${name}, ${line1}, will be removed.`,
      nextDefault: 'Your newest other address becomes the default.',
      confirm: 'Remove address',
      removing: 'Removing',
      keep: 'Keep it',
    },
    problems: {
      fullNameMissing: 'Enter the name of the person receiving it.',
      phoneWrong: 'Enter a 10 digit Indian mobile number.',
      line1Missing: 'Enter the house number and street.',
      cityMissing: 'Enter the city or town.',
      stateMissing: 'Choose a state or union territory.',
      pincodeWrong: 'Enter a 6 digit PIN code.',
      tooLong: (most: number) => `This has at most ${most} characters.`,
      resting:
        'We could not save the address just now. Please try again in a minute.',
      removing:
        'We could not remove the address just now. Please try again in a minute.',
    },
  },
  // Changing the password while signed in (part 14B). The API then ends
  // every session, this one too.
  changePassword: {
    title: 'Change your password',
    description: 'Change the password of your Herbal Dot account.',
    intro:
      'Changing it signs you out on every device, this one too. Then sign in with the new password.',
    current: 'Current password',
    new: 'New password',
    submit: 'Change password',
    submitting: 'Changing',
    back: 'Back to your account',
    problems: {
      currentMissing: 'Enter your current password.',
      currentWrong: 'The current password is not right.',
      same: 'Choose a password different from the current one.',
      resting:
        'We could not change your password just now. Please try again in a minute.',
    },
  },
  // Deleting one's own account (part 17B, ADR 0053): the password as
  // proof, once nothing is still on its way.
  deleteAccount: {
    title: 'Delete your account',
    description: 'Delete your Herbal Dot account.',
    intro: 'This cannot be undone. Enter your password to delete your account.',
    erased: {
      title: 'What we erase',
      items: [
        'Your name, email address and password',
        'Your saved addresses and your cart',
        'Your help requests and their messages',
        'Your sign in on every device',
      ],
    },
    kept: {
      title: 'What we keep',
      text: 'Your orders, their payments and returns, with the name, address and phone they went to. Tax law asks us to keep them, tied to no account.',
    },
    again: 'You can sign up again with the same email at any time.',
    password: 'Password',
    submit: 'Delete my account',
    submitting: 'Deleting',
    back: 'Back to your account',
    // Said when something is still on its way: nothing was deleted.
    open: {
      title: 'Your account is not deleted yet',
      intro:
        'Something is still on its way. Once it is done, you can delete your account.',
      orders: 'Orders not yet delivered',
      returns: 'Returns being handled',
      refunds: 'Refunds on their way, for orders',
      see: 'See your orders',
    },
    problems: {
      passwordMissing: 'Enter your password.',
      passwordWrong: 'The password is not right.',
      resting:
        'We could not delete your account just now. Please try again in a minute.',
    },
  },
  // Help requests (part 18A, ADR 0054): the customer asks, the shop answers
  // on the page and says so by email. Text only.
  support: {
    title: 'Your help requests',
    description: 'Your questions to Herbal Dot, and our answers.',
    intro:
      'Ask about an order, a payment, a product or your account. We answer here, and email you when we do.',
    ask: 'Ask for help',
    empty: 'No help requests yet',
    emptyHint:
      'Ask us about an order, a payment, a product or your account, and follow the answer here.',
    noMore: 'No more help requests',
    more: 'Show more requests',
    start: 'Back to the latest',
    reference: (reference: string) => `Request ${reference}`,
    // Read out after the subject, so the link says which request it is.
    which: (reference: string) => `, request ${reference}`,
    lastMessage: (day: string) => `Last message on ${day}`,
    status: {
      OPEN: 'Waiting for us',
      ANSWERED: 'We answered',
      RESOLVED: 'Resolved',
    },
    topics: {
      ORDER: { label: 'An order', hint: 'Where it is, or what arrived' },
      PAYMENT: {
        label: 'A payment or a refund',
        hint: 'Paying, or money coming back',
      },
      PRODUCT: {
        label: 'A product',
        hint: 'What is in it, or how to use it',
      },
      ACCOUNT: { label: 'Your account', hint: 'Signing in, or your details' },
      OTHER: { label: 'Something else', hint: 'Anything we have not listed' },
    },
    // Asking: the form.
    new: {
      title: 'Ask for help',
      description: 'Ask Herbal Dot a question.',
      intro:
        'We answer as soon as we can, on the page of your request, and email you when we do.',
      topic: 'What is it about?',
      order: 'Which order',
      orderHint: 'Choose one if it helps us find it.',
      orderNone: 'No order',
      orderOption: (reference: string, day: string) =>
        `Order ${reference}, ${day}`,
      subject: 'Subject',
      subjectHint: 'A few words, such as where is my order.',
      message: 'Your message',
      messageHint:
        'At most 2000 characters. Never write a card number or a password.',
      submit: 'Send request',
      submitting: 'Sending',
      back: 'Back to your help requests',
      problems: {
        topic: 'Choose what it is about.',
        order: 'Choose one of your orders, or no order.',
        subject: 'Write a subject.',
        subjectLong: 'A subject has at most 120 characters.',
        message: 'Write your message.',
        messageLong: 'A message has at most 2000 characters.',
        tooMany:
          'You have 5 open requests. Once one is resolved, you can ask again.',
        resting:
          'We could not send your request just now. Please try again in a minute.',
      },
    },
    // One request: its messages, and the reply.
    request: {
      description: 'Your help request to Herbal Dot.',
      about: 'About',
      orderLink: (reference: string) => `Order ${reference}`,
      you: 'You',
      shop: 'Herbal Dot',
      messages: 'Messages',
      standing: {
        OPEN: 'Waiting for our answer. We email you when we reply.',
        ANSWERED: 'We answered. Reply below if you need more help.',
        RESOLVED: (until: string) =>
          `Resolved. If you need more help, reply by ${until} to open it again.`,
        CLOSED: 'Resolved. To ask about it again, send a new request.',
      },
      reply: 'Your reply',
      replyHint:
        'At most 2000 characters. Never write a card number or a password.',
      send: 'Send reply',
      sending: 'Sending',
      askAgain: 'Ask for help again',
      back: 'All your help requests',
      done: {
        opened: 'Your request is sent. We email you when we answer.',
        sent: 'Your reply is sent.',
      },
      problems: {
        message: 'Write your reply.',
        messageLong: 'A reply has at most 2000 characters.',
        closed:
          'This request was resolved more than 14 days ago. Please send a new request.',
        tooMany: 'This request has 50 messages. Please send a new request.',
        resting:
          'We could not send your reply just now. Please try again in a minute.',
      },
    },
  },
  // The bell and the customer's notifications (part 18B, ADR 0055). Each
  // says what its email said.
  notifications: {
    title: 'Notifications',
    description:
      'News of your orders, your returns and your help requests at Herbal Dot.',
    intro:
      'Each step of your orders and returns, and our replies to your help requests. The latest 20 show here.',
    empty: 'Nothing here yet',
    emptyHint:
      'When an order moves on, a return is handled or we answer a help request, you see it here.',
    new: 'New',
    // The bell in the menu, read out with how many are new.
    bell: 'Notifications',
    bellHolding: (count: number) => `Notifications, ${count} new`,
    kinds: {
      ORDER_PAID: (order: string) => `Your order ${order} is confirmed`,
      ORDER_PACKED: (order: string) => `Your order ${order} is packed`,
      ORDER_SHIPPED: (order: string) => `Your order ${order} is on its way`,
      SHIPMENT_CORRECTED: (order: string) =>
        `New tracking details for your order ${order}`,
      ORDER_DELIVERED: (order: string) => `Your order ${order} is delivered`,
      ORDER_CANCELLED: (order: string) => `Your order ${order} is cancelled`,
      REFUND_PROCESSED: (order: string) =>
        `Your refund for order ${order} is complete`,
      RETURN_ACCEPTED: (orderReturn: string) =>
        `Your return ${orderReturn} is accepted`,
      RETURN_REFUSED: (orderReturn: string) =>
        `Your return ${orderReturn} is not accepted`,
      RETURN_PICKUP_BOOKED: (orderReturn: string) =>
        `A courier will pick up your return ${orderReturn}`,
      RETURN_PICKUP_CORRECTED: (orderReturn: string) =>
        `New pickup details for your return ${orderReturn}`,
      RETURN_RECEIVED: (orderReturn: string) =>
        `Your return ${orderReturn} has arrived`,
      TICKET_REPLIED: (request: string) =>
        `We replied to your request ${request}`,
    },
    // Money given back, with how much.
    refunded: (amount: string, order: string) =>
      `Your refund of ${amount} for order ${order} is complete`,
  },
  // The policy pages (part 14B, ADR 0040). Their words are the Super
  // User's, from the console; these are only the names and the frame.
  policies: {
    pages: {
      privacy: {
        title: 'Privacy policy',
        description:
          'The privacy policy of Herbal Dot: what personal details we keep, why, and for how long.',
      },
      terms: {
        title: 'Terms and conditions',
        description:
          'The terms for ordering from Herbal Dot and for using its website.',
      },
      refunds: {
        title: 'Refunds and cancellations',
        description:
          'When an order from Herbal Dot can be cancelled or returned, and how the money comes back.',
      },
      shipping: {
        title: 'Shipping and delivery',
        description:
          'Where Herbal Dot delivers, what delivery costs, and how long it takes.',
      },
      contact: {
        title: 'Contact us',
        description: 'How to reach Herbal Dot.',
      },
    },
    updated: 'Last updated',
    // Not published yet: said plainly, with a way on.
    pending: 'We are still writing this page.',
    pendingHint: 'Please come back soon.',
  },
  // A product's own page (part 14A). Buying comes with the cart (14C).
  productPage: {
    // When staff gave the product no summary: no claim, only facts.
    description: (name: string) =>
      `${name} at Herbal Dot. Prices include GST, and delivery is free from ₹499.`,
    photos: 'Photos',
    // Before the brand's name, which leads to its products in the shop.
    by: 'By',
    showPhoto: (at: number, of: number) => `Show photo ${at} of ${of}`,
    packs: {
      heading: 'Pack sizes',
      mrp: (price: string) => `MRP ${price}`,
      save: (amount: string) => `You save ${amount}`,
      inStock: 'In stock',
      outOfStock: 'Out of stock',
      none: 'Not on sale yet. Please come back soon.',
      terms:
        'Prices include GST. Delivery is free on orders of ₹499 or more, and ₹49 below that.',
    },
    // Choosing a pack size and how many, for the cart (part 14C).
    add: {
      howMany: 'How many packs',
      submit: 'Add to cart',
      adding: 'Adding',
      noneInStock:
        'None of its pack sizes is in stock just now. Please come back soon.',
      added: (packs: string, pack: string) =>
        `Added ${packs} of ${pack} to your cart.`,
      seeCart: 'See your cart',
      problems: {
        full: (room: number) =>
          room === 0
            ? 'Your cart already holds 4 packs of this product, the most for one product.'
            : `Your cart already holds ${4 - room} of this product. You can add ${room} more: 4 at most, all sizes together.`,
        stock:
          'That pack size has just run out. Please choose another, or come back soon.',
        gone: 'That pack size is no longer sold. Please choose another.',
        resting: 'We could not add it just now. Please try again in a minute.',
        choose: 'Choose a pack size in stock, and how many packs.',
      },
    },
    // A pack's net quantity, as its label gives it.
    units: {
      G: (n: string) => `${n} g`,
      KG: (n: string) => `${n} kg`,
      ML: (n: string) => `${n} ml`,
      L: (n: string) => `${n} L`,
      CAPSULES: (n: string) => (n === '1' ? '1 capsule' : `${n} capsules`),
      TABLETS: (n: string) => (n === '1' ? '1 tablet' : `${n} tablets`),
      PIECES: (n: string) => (n === '1' ? '1 piece' : `${n} pieces`),
    },
    about: 'About it',
    ingredients: 'Ingredients',
    usage: 'How to use it',
    label: {
      heading: 'Licence and maker',
      licence: {
        AYURVEDIC_MEDICINE: 'AYUSH licence',
        FOOD_OR_SUPPLEMENT: 'FSSAI licence',
        COSMETIC: 'Cosmetics licence',
      },
      maker: 'Made by',
      address: 'Maker’s address',
      origin: 'Country of origin',
    },
  },
  notFound: {
    title: 'Page not found',
    heading: 'We couldn’t find that page',
    body: 'The link may be old, or the page may have moved.',
    home: 'Back to the shop',
  },
  unavailable: {
    title: 'Back in a moment',
    heading: 'The shop is taking a short break',
    body: 'Please try again in a minute.',
    retry: 'Try again',
  },
  failed: {
    title: 'Something went wrong',
    heading: 'Something went wrong',
    body: 'Please try again. If it keeps happening, come back a little later.',
    retry: 'Try again',
  },
} as const;
