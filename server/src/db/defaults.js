import { DEFAULT_VIP_PRICE_KOBO, VVIP_PRICE_KOBO } from '../config.js';

// Configuration defaults inserted once. Existing values are never overwritten.

export const PLAN_DEFAULTS = [
  {
    tier: 'vip',
    name: 'VIP Membership',
    price_kobo: DEFAULT_VIP_PRICE_KOBO,
    tagline: 'Learn by doing, with the Ghost Offers Studio team beside you.',
    benefits: [
      'Exclusive private sessions with the Ghost Offers Studio team',
      'Guided practical demonstrations of AI business tools',
      'Direct implementation guidance for your business',
      'Private VIP live-session links',
      'Exclusive learning materials and downloadable resources',
      'Session recordings you can rewatch',
      'Practical exercises, assignments and feedback',
      'Ask the team questions throughout the program',
      'Private VIP WhatsApp channel',
    ],
  },
  {
    tier: 'vvip',
    name: 'VVIP Membership',
    price_kobo: VVIP_PRICE_KOBO,
    tagline: 'Our most advanced, hands-on business implementation experience.',
    benefits: [
      'Everything in VIP',
      'Exclusive VVIP WhatsApp community',
      'Advanced VVIP-only sessions',
      'Additional exclusive VVIP resources and templates',
      'Priority answers from the team',
      'Continued access to all eligible recordings',
    ],
  },
];

export const PERMISSION_DEFAULTS = [
  ['public_sessions', 'Join public live sessions', { free: true, vip: true, vvip: true }],
  ['premium_sessions', 'Join VIP and VVIP private sessions (also limited by each session\'s level)', { free: false, vip: true, vvip: true }],
  ['training_videos', 'Watch training videos at or below their level', { free: true, vip: true, vvip: true }],
  ['recordings', 'Watch session recordings at or below their level', { free: true, vip: true, vvip: true }],
  ['resources', 'Download resources at or below their level', { free: true, vip: true, vvip: true }],
  ['assignments', 'View and submit practical assignments', { free: false, vip: true, vvip: true }],
  ['ask_questions', 'Ask the team questions', { free: false, vip: true, vvip: true }],
  ['vip_welcome_experience', 'See the exclusive VIP welcome experience', { free: false, vip: true, vvip: true }],
  ['community_public', 'Public WhatsApp channel', { free: true, vip: true, vvip: true }],
  ['community_vip', 'VIP WhatsApp channel', { free: false, vip: true, vvip: true }],
  ['community_vvip', 'VVIP WhatsApp community', { free: false, vip: false, vvip: true }],
];

import { controls } from '../services/platform-features.js';
export const FEATURE_DEFAULTS = [
  ...controls,
  ['vvip_purchase', false, 'VVIP membership sales', 'When off, VVIP cannot be bought or granted by payment. Existing VVIP members keep their access.'],
  ['vip_purchase', true, 'VIP membership sales', 'When off, the VIP payment button is hidden and VIP payments are refused.'],
  ['registration', true, 'New registrations', 'Allow new people to create an account.'],
  ['email_notifications', true, 'Email delivery', 'Send emails for notifications. Website notifications still work when this is off.'],
  ['automatic_reminders', true, 'Automatic program reminders', 'Create the 7, 3 and 1 day, 1 hour and session-start reminders automatically.'],
  ['bulk_email_campaigns', false, 'Bulk email campaigns', 'When off, campaigns can only go to individually chosen people. Turn on after a successful test send.'],
  ['member_questions', true, 'Member questions', 'Let eligible members send questions to the team.'],
  ['assignment_submissions', true, 'Assignment submissions', 'Let eligible members submit practical assignments.'],
];

const PREPARATION = [
  'Use a laptop or a smartphone with a stable internet connection.',
  'Create a free Gmail account if you do not already have one.',
  'Have a notebook ready for practical exercises.',
  'Think of one business problem you want AI to help you solve.',
];

// Every key below is a CMS section editable from the Super Admin dashboard.
// Fields whose names end in "Html" are rich text and are sanitized on save.
export const SETTING_DEFAULTS = {
  branding: {
    siteName: 'Ghost Offers Studio',
    poweredBy: 'Powered by EasySalesExport',
    tagline: 'AI Business Empowerment & Practical Training',
    logoUrl: '',
    faviconUrl: '',
    supportEmail: '',
    supportWhatsapp: '',
  },
  navigation: {
    home: 'Home',
    benefits: 'Benefits',
    program: 'Program',
    membership: 'Membership',
    faq: 'FAQ',
    login: 'Log in',
    register: 'Register',
    dashboard: 'My dashboard',
    logout: 'Log out',
  },
  landing: {
    heroBadge: 'AI Business Empowerment & Practical Training',
    heroTitle: 'Empower your business with artificial intelligence',
    heroSubtitle:
      'Ghost Offers Studio is an AI business empowerment and practical training platform. We help individuals, entrepreneurs and business owners use AI tools, automation and digital skills to grow real businesses.',
    heroPrimaryButton: 'Register free',
    heroSecondaryButton: 'Log in',
    slideSeconds: 7,
    heroImages: [
      { url: 'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1600&q=70', alt: 'Artificial intelligence', position: 'center', fit: 'cover', overlay: 70 },
      { url: 'https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=1600&q=70', alt: 'Business team training', position: 'center', fit: 'cover', overlay: 70 },
      { url: 'https://images.unsplash.com/photo-1531482615713-2afd69097998?auto=format&fit=crop&w=1600&q=70', alt: 'Entrepreneurs learning together', position: 'center', fit: 'cover', overlay: 70 },
    ],
    missionTitle: 'Our mission',
    missionHtml:
      '<p>We are <strong>not</strong> an affiliate marketing company. We are an AI business empowerment and practical training company.</p><p>Our mission is to put artificial intelligence, AI-powered business tools, automation and practical digital skills into the hands of individuals, entrepreneurs and business owners, so they can grow their businesses.</p>',
    benefitsTitle: 'Why join Ghost Offers Studio',
    benefitsSubtitle: 'Practical skills you can apply in your business the same day.',
    benefits: [
      { title: 'Practical AI training', text: 'Hands-on sessions where you use real AI tools on real business tasks.', imageUrl: '' },
      { title: 'Business automation', text: 'Learn to automate marketing, customer service and daily operations.', imageUrl: '' },
      { title: 'Live demonstrations', text: 'Watch the team build, step by step, then do it yourself.', imageUrl: '' },
      { title: 'Recordings and resources', text: 'Rewatch sessions and download templates to keep learning.', imageUrl: '' },
      { title: 'Community support', text: 'Learn alongside other entrepreneurs in our WhatsApp community.', imageUrl: '' },
      { title: 'Implementation guidance', text: 'VIP members get direct guidance on applying AI to their own business.', imageUrl: '' },
    ],
    programTitle: 'Upcoming program',
    programSubtitle: 'Four days of practical AI business training.',
    countdownLabel: 'Program starts in',
    plansTitle: 'Membership options',
    plansSubtitle: 'Start free. Upgrade for private sessions, demonstrations and direct guidance.',
    ctaTitle: 'Ready to put AI to work in your business?',
    ctaText: 'Create your free account and watch the introductory videos today.',
    ctaButton: 'Create my account',
  },
  banners: {
    items: [],
  },
  faq: {
    title: 'Frequently asked questions',
    items: [
      { question: 'Is Ghost Offers Studio an affiliate marketing company?', answerHtml: '<p>No. We are an AI business empowerment and practical training company. We teach you to use AI tools and automation in your own business.</p>' },
      { question: 'Do I need technical experience?', answerHtml: '<p>No. Every session is practical and explained step by step. A smartphone or laptop and an internet connection are enough.</p>' },
      { question: 'What is the difference between Free and VIP?', answerHtml: '<p>Free members get public sessions, announcements and public training videos. VIP members also get private sessions with our team, guided demonstrations, recordings, resources, assignments and the private VIP WhatsApp channel.</p>' },
      { question: 'How do I pay?', answerHtml: '<p>Payments are processed securely by Paystack. Your membership is upgraded automatically once the payment is confirmed.</p>' },
    ],
  },
  footer: {
    aboutHtml: '<p>Ghost Offers Studio, powered by EasySalesExport, is an AI business empowerment and practical training platform.</p>',
    links: [],
    copyright: '© Ghost Offers Studio. All rights reserved.',
  },
  auth: {
    registerTitle: 'Create your account',
    registerSubtitle: 'Join Ghost Offers Studio and start your AI business empowerment journey.',
    registerButton: 'Create account',
    loginTitle: 'Welcome back',
    loginSubtitle: 'Log in to continue your training.',
    loginButton: 'Log in',
  },
  onboarding: {
    welcomeTitle: 'Welcome to Ghost Offers Studio',
    welcomeSubtitle: 'Watch these short videos to understand how the program works.',
    opportunityTitle: 'The AI business empowerment opportunity',
    opportunityHtml:
      '<p>Artificial intelligence is changing how businesses market, sell and serve customers. Through Ghost Offers Studio you will learn practical ways to use AI tools and automation to save time, reach more customers and grow your income.</p>',
    continueButton: 'Continue',
    membershipTitle: 'Choose your membership',
    membershipSubtitle: 'Join the four-day program free, or upgrade for a hands-on experience with our team.',
    programExplanationHtml:
      '<p>The four-day AI Business Empowerment Program combines live training, practical demonstrations and guided exercises. Each day focuses on a different part of your business.</p>',
    skipButton: 'Continue with Free membership',
    skipNote: 'You can upgrade at any time from your dashboard.',
    programIntroTitle: 'Your four-day program',
    vipWelcomeTitle: 'Welcome to your exclusive experience',
    vipWelcomeHtml:
      '<p>Welcome to the inner circle. You now have private sessions with our team, guided demonstrations and direct help applying AI to your business.</p>',
    privateSessionsHtml: '<p>You will join private sessions with the Ghost Offers Studio team where you can ask questions and get guidance on your own business.</p>',
    demonstrationsHtml: '<p>Every day includes guided practical demonstrations. Watch the team use each tool, then follow the same steps yourself.</p>',
    liveSessionsHtml: '<p>Your private session links appear on your dashboard under the program schedule. Open your dashboard a few minutes before each session.</p>',
    recordingsHtml: '<p>After each session, the recording is published to your Recordings library, usually within 24 hours. You can rewatch it as often as you like.</p>',
    preparation: PREPARATION,
  },
  dashboard: {
    freeWelcome: 'Welcome, {{name}}. Your free membership gives you public sessions, announcements and training videos.',
    vipWelcome: 'Welcome back, {{name}}. Your VIP access includes private sessions, demonstrations, recordings and resources.',
    vvipWelcome: 'Welcome back, {{name}}. You have our full VVIP experience, including advanced sessions and the VVIP community.',
    upgradeTitle: 'Unlock the full experience',
    upgradeText: 'Upgrade for private sessions with our team, guided demonstrations, recordings and resources.',
    communityTitle: 'Community',
  },
  highfield: {
    url: '',
    label: 'Register on Highfield',
    description: 'Complete your Highfield registration using the link below before continuing.',
  },
  community: {
    public: { url: '', active: false },
    vip: { url: '', active: false },
    vvip: { url: '', active: false },
  },
};

export const VIDEO_SLOTS = [
  ['intro_1', 'Welcome to Ghost Offers Studio', 'Who we are and how AI business empowerment works.'],
  ['intro_2', 'How the program works', 'What happens next and how to get the most from the program.'],
  ['program_intro', 'Inside the four-day AI business empowerment program', 'What you will learn, the tools we will demonstrate, the practical activities and how to prepare.'],
  ['vip_welcome', 'Your VIP welcome', 'A personal welcome to VIP members from the Ghost Offers Studio team.'],
  ['vvip_welcome', 'Your VVIP welcome', 'A personal welcome to VVIP members.'],
];

export const NOTIFICATION_RULE_DEFAULTS = [
  ['registration_confirmation', 'Registration confirmation', 'Welcome to Ghost Offers Studio, {{name}}',
    'Your account is ready. Log in to watch the introductory videos and choose your membership.'],
  ['program_7d', 'Seven days before the program', '{{program}} starts in 7 days',
    '{{program}} begins on {{start}}. Watch the introduction video and prepare your tools.'],
  ['program_3d', 'Three days before the program', '{{program}} starts in 3 days',
    'Only three days to go. {{program}} begins on {{start}}.'],
  ['program_1d', 'One day before the program', '{{program}} starts tomorrow',
    '{{program}} begins tomorrow, {{start}}. Check your dashboard for your session links.'],
  ['session_1h', 'One hour before a session', '{{session}} starts in 1 hour',
    '{{session}} starts at {{start}}. Your link is on your dashboard.'],
  ['session_start', 'Session starting', '{{session}} is starting now',
    '{{session}} is live now. Open your dashboard to join.'],
  ['recording_published', 'New recording available', 'New recording: {{title}}',
    'A new recording is available in your library: {{title}}.'],
];

export function defaultProgram() {
  return {
    title: 'Four-Day AI Business Empowerment Program',
    slug: 'four-day-ai-business-empowerment',
    summary: 'Four days of practical AI training for entrepreneurs and business owners.',
    description:
      'Over four days you will learn how to use artificial intelligence and automation in your business, watch live demonstrations of AI business tools and complete practical activities that you can apply immediately.',
    what_you_learn: [
      'How AI tools can save time and grow sales',
      'Creating marketing content with AI',
      'Automating customer conversations',
      'Building a practical AI workflow for your business',
    ],
    tools: ['ChatGPT and other AI assistants', 'AI design tools', 'Automation platforms', 'WhatsApp Business tools'],
    preparation: SETTING_DEFAULTS.onboarding.preparation,
    days: [
      [1, 'Day 1: Foundations of AI for business'],
      [2, 'Day 2: AI for marketing and content'],
      [3, 'Day 3: Automation and customer engagement'],
      [4, 'Day 4: Building your AI business workflow'],
    ],
  };
}

// Feature catalogue cards, inserted once by key. Super Admin can edit, hide or reorder them.
// [key, tier, permission, icon, link, title, description, benefits]
export const FEATURE_CARD_DEFAULTS = [
  ['free_live_sessions', 'free', 'public_sessions', 'radio', '/dashboard/program', 'Public live sessions',
    'Join the free live training sessions of the program.', ['Live teaching from the Ghost Offers Studio team', 'Program schedule and reminders']],
  ['free_training_videos', 'free', 'training_videos', 'play', '/dashboard/library', 'Training videos',
    'Watch the free training videos at your own pace.', ['Step-by-step lessons', 'Track what you have completed']],
  ['free_video_lessons', 'free', null, 'clapperboard', '/dashboard/lessons', 'Video lessons',
    'Scheduled lessons released on the dashboard, with a countdown to each one.', ['New lessons announced in advance', 'Learning progress tracking']],
  ['free_resources', 'free', 'resources', 'folder', '/dashboard/resources', 'Free resources',
    'Download the free guides and materials.', ['Practical guides', 'Checklists you can reuse']],
  ['free_community', 'free', 'community_public', 'message', '/dashboard', 'Public WhatsApp channel',
    'Program announcements, reminders and updates.', ['Announcements in one place', 'Reminders before each session']],
  ['vip_practical_training', 'vip', 'premium_sessions', 'wrench', '/dashboard/program', 'VIP practical training',
    'Hands-on sessions where you apply AI tools to your own business with the team guiding you.', ['Guided practical demonstrations', 'Direct implementation guidance', 'Private VIP live-session links']],
  ['vip_coaching', 'vip', 'premium_sessions', 'users', '/dashboard/program', 'VIP private coaching sessions',
    'Private sessions with the Ghost Offers Studio team.', ['Small private sessions', 'Answers specific to your business']],
  ['vip_welcome_video', 'vip', 'vip_welcome_experience', 'crown', '/dashboard', 'VIP welcome video',
    'An exclusive welcome video and onboarding for VIP members.', ['What to expect from VIP', 'How to get the most from the program']],
  ['vip_recordings', 'vip', 'recordings', 'film', '/dashboard/library', 'VIP training recordings',
    'Rewatch the recordings of VIP sessions whenever you need them.', ['Recordings of private sessions', 'Rewatch at your own pace']],
  ['vip_assignments', 'vip', 'assignments', 'clipboard', '/dashboard/assignments', 'Practical assignments and feedback',
    'Practical exercises with feedback from the team.', ['Exercises for each day', 'Feedback on your work']],
  ['vip_questions', 'vip', 'ask_questions', 'help', '/dashboard/questions', 'Ask the team',
    'Send your questions to the team throughout the program.', ['Direct answers from the team', 'Help when you get stuck']],
  ['vip_community', 'vip', 'community_vip', 'message', '/dashboard', 'VIP WhatsApp community',
    'A private channel for VIP members.', ['Session links and practical tips', 'Direct guidance from the team']],
  ['vvip_exclusive_training', 'vvip', 'premium_sessions', 'gem', '/dashboard/program', 'VVIP exclusive training',
    'Advanced training reserved for VVIP members.', ['Advanced business implementation', 'Everything in VIP']],
  ['vvip_practical_sessions', 'vvip', 'premium_sessions', 'rocket', '/dashboard/program', 'VVIP practical sessions',
    'Deep hands-on sessions to put AI to work in your business.', ['Advanced VVIP-only sessions', 'Priority answers from the team']],
  ['vvip_premium_resources', 'vvip', 'resources', 'gift', '/dashboard/resources', 'VVIP premium resources',
    'Exclusive templates and resources for VVIP members.', ['Additional templates', 'Premium resource library']],
  ['vvip_community', 'vvip', 'community_vvip', 'shield', '/dashboard', 'VVIP community',
    'An exclusive community for VVIP members.', ['Exclusive VVIP WhatsApp community', 'Priority support']],
];
