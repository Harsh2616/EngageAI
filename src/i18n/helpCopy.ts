export type HelpLang = 'en' | 'kn' | 'hi'

export interface HelpTranslation {
  imLost: string
  stillStuck: string
  gotItNow: string
  helpIdle: string
  helpSnoozed: string
  snoozeLabel: string
  options: {
    '60s Recap': string
    'Worked Example': string
    'Quick Hint': string
    '2m Break': string
  }
  workedExample: string
  quickHint: string
  recapSuffix: string
  transferTitle: string
  transferQuestion: string
  transferChoices: [string, string]
  transferOk: string
  transferRetry: string
  peerHintsTitle: string
  peerHintsLocked: string
  peerHintsEmpty: string
  peerHintPlaceholder: string
  peerHintSubmit: string
}

export const helpCopy: Record<HelpLang, HelpTranslation> = {
  en: {
    imLost: "I'm Lost",
    stillStuck: 'Still stuck on this',
    gotItNow: 'Got it now',
    helpIdle: 'Help is here when you need it',
    helpSnoozed: 'Help snoozed',
    snoozeLabel: 'Snooze 2m',
    options: {
      '60s Recap': '60s Recap',
      'Worked Example': 'Worked Example',
      'Quick Hint': 'Quick Hint',
      '2m Break': '2m Break',
    },
    workedExample: '15 marbles: 5 green, 2 striped. Since the marble is green, only 5 remain: P(striped | green) = 2 / 5.',
    quickHint: 'First shrink the denominator to outcomes that match what you already know.',
    recapSuffix: 'Before counting, say what you know, cross out outcomes that fail the clue, and count only what remains.',
    transferTitle: 'Did that click? Try this quick 15s check:',
    transferQuestion: 'A bag has 4 red and 6 green marbles (2 green are striped). Given the marble is green, what is P(striped | green)?',
    transferChoices: ['2 / 6 (only green count)', '2 / 10 (all marbles)'],
    transferOk: 'Recovered! Only the 6 green marbles remain in the denominator.',
    transferRetry: 'Close — once you know it is green, cross out the 4 red marbles first.',
    peerHintsTitle: 'Anonymous Peer Hints (5+ students checked in)',
    peerHintsLocked: 'Peer tips unlock automatically if 5 or more classmates need help on this step.',
    peerHintsEmpty: 'No peer tips shared yet — if this step clicked for you, share an anonymous 1-line tip.',
    peerHintPlaceholder: 'Share a 1-sentence tip for classmates (zero names shown)…',
    peerHintSubmit: 'Share Anonymous Tip',
  },
  kn: {
    imLost: 'ನನಗೆ ಅರ್ಥವಾಗುತ್ತಿಲ್ಲ',
    stillStuck: 'ಇನ್ನೂ ಗೊಂದಲವಿದೆ',
    gotItNow: 'ಈಗ ಅರ್ಥವಾಯಿತು',
    helpIdle: 'ನಿಮಗೆ ಬೇಕಾದಾಗ ಸಹಾಯ ಇಲ್ಲಿದೆ',
    helpSnoozed: 'ಸಹಾಯ 2 ನಿಮಿಷ ವಿರಾಮದಲ್ಲಿದೆ',
    snoozeLabel: '2 ನಿಮಿಷ ವಿರಾಮ',
    options: {
      '60s Recap': '60 ಸೆಕೆಂಡ್ ಸಾರಾಂಶ',
      'Worked Example': 'ಬಿಡಿಸಿದ ಉದಾಹರಣೆ',
      'Quick Hint': 'ತ್ವರಿತ ಸುಳಿವು',
      '2m Break': '2 ನಿಮಿಷ ವಿಶ್ರಾಂತಿ',
    },
    workedExample: '15 ಗೋಲಿಗಳು: 5 ಹಸಿರು, 2 ಪಟ್ಟೆ. ಗೋಲಿ ಹಸಿರು ಎಂದು ತಿಳಿದಾಗ 5 ಮಾತ್ರ ಉಳಿಯುತ್ತವೆ: P(ಪಟ್ಟೆ | ಹಸಿರು) = 2 / 5.',
    quickHint: 'ಮೊದಲು ನಿಮಗೆ ತಿಳಿದಿರುವ ಸುಳಿವಿಗೆ ಹೊಂದುವ ಫಲಿತಾಂಶಗಳನ್ನು ಮಾತ್ರ ಛೇದದಲ್ಲಿ (denominator) ಉಳಿಸಿ.',
    recapSuffix: 'ಎಣಿಸುವ ಮೊದಲು, ನಿಮಗೆ ತಿಳಿದಿರುವುದನ್ನು ಹೇಳಿ, ಹೊಂದದ ಫಲಿತಾಂಶಗಳನ್ನು ತೆಗೆದುಹಾಕಿ, ಉಳಿದವುಗಳನ್ನು ಮಾತ್ರ ಎಣಿಸಿ.',
    transferTitle: 'ಇದು ಅರ್ಥವಾಯಿತೇ? ಈ 15 ಸೆಕೆಂಡ್ ಪ್ರಶ್ನೆಯನ್ನು ಪ್ರಯತ್ನಿಸಿ:',
    transferQuestion: 'ಚೀಲದಲ್ಲಿ 4 ಕೆಂಪು ಮತ್ತು 6 ಹಸಿರು ಗೋಲಿಗಳಿವೆ (2 ಹಸಿರು ಪಟ್ಟೆಯವು). ಗೋಲಿ ಹಸಿರು ಎಂದು ತಿಳಿದಾಗ P(ಪಟ್ಟೆ | ಹಸಿರು) ಎಷ್ಟು?',
    transferChoices: ['2 / 6 (ಹಸಿರು ಗೋಲಿಗಳು ಮಾತ್ರ)', '2 / 10 (ಎಲ್ಲಾ ಗೋಲಿಗಳು)'],
    transferOk: 'ಸರಿ! ಕೇವಲ 6 ಹಸಿರು ಗೋಲಿಗಳು ಮಾತ್ರ ಛೇದದಲ್ಲಿ ಉಳಿಯುತ್ತವೆ.',
    transferRetry: 'ಹತ್ತಿರದಲ್ಲಿದ್ದೀರಿ — ಗೋಲಿ ಹಸಿರು ಎಂದು ತಿಳಿದಾಗ 4 ಕೆಂಪು ಗೋಲಿಗಳನ್ನು ಬಿಡಿ.',
    peerHintsTitle: 'ಅನಾಮಧೇಯ ಸಹಪಾಠಿ ಸುಳಿವುಗಳು (5+ ವಿದ್ಯಾರ್ಥಿಗಳು)',
    peerHintsLocked: 'ಕನಿಷ್ಠ 5 ಸಹಪಾಠಿಗಳು ಸಹಾಯ ಕೇಳಿದಾಗ ಸುಳಿವುಗಳು ತೆರೆಯುತ್ತವೆ.',
    peerHintsEmpty: 'ಇನ್ನೂ ಯಾವುದೇ ಸಹಪಾಠಿ ಸುಳಿವುಗಳಿಲ್ಲ — ನಿಮಗೆ ಅರ್ಥವಾಗಿದ್ದರೆ ಒಂದು ಸಾಲಿನ ಸುಳಿವು ಹಂಚಿಕೊಳ್ಳಿ.',
    peerHintPlaceholder: 'ಸಹಪಾಠಿಗಳಿಗಾಗಿ ಒಂದು ಸಾಲಿನ ಸುಳಿವು ಬರೆಯಿರಿ (ಹೆಸರು ತೋರಿಸುವುದಿಲ್ಲ)…',
    peerHintSubmit: 'ಅನಾಮಧೇಯ ಸುಳಿವು ಹಂಚಿ',
  },
  hi: {
    imLost: 'मुझे समझ नहीं आ रहा',
    stillStuck: 'अभी भी अटका हूँ',
    gotItNow: 'अब समझ आ गया',
    helpIdle: 'जरूरत पड़ने पर मदद यहाँ है',
    helpSnoozed: 'मदद 2 मिनट के लिए रुकी है',
    snoozeLabel: '2 मि. रोकें',
    options: {
      '60s Recap': '60 सेकंड सार',
      'Worked Example': 'हल उदाहरण',
      'Quick Hint': 'तुरंत संकेत',
      '2m Break': '2 मिनट ब्रेक',
    },
    workedExample: '15 गोलियाँ: 5 हरी, 2 धारीदार। गोली हरी है तो केवल 5 ही बचती हैं: P(धारीदार | हरी) = 2 / 5.',
    quickHint: 'पहले हर (denominator) को केवल उन्हीं परिणामों तक सीमित करें जो दी गई जानकारी से मेल खाते हैं।',
    recapSuffix: 'गिनने से पहले, जानें कि क्या दिया गया है, बाकी विकल्प हटाएँ, और बचे हुए परिणाम ही गिनें।',
    transferTitle: 'क्या यह समझ आया? यह 15 सेकंड की जाँच करें:',
    transferQuestion: 'थैले में 4 लाल और 6 हरी गोलियाँ हैं (2 हरी धारीदार हैं)। यदि गोली हरी है, तो P(धारीदार | हरी) क्या है?',
    transferChoices: ['2 / 6 (केवल हरी गोलियाँ)', '2 / 10 (सभी गोलियाँ)'],
    transferOk: 'बिलकुल सही! हर में केवल 6 हरी गोलियाँ ही बचती हैं।',
    transferRetry: 'करीब हैं — जब पता है कि गोली हरी है, तो 4 लाल गोलियाँ हटा दें।',
    peerHintsTitle: 'गुमनाम सहपाठी संकेत (5+ छात्र जुड़े)',
    peerHintsLocked: 'जब 5 या अधिक सहपाठी इस चरण पर मदद माँगेंगे तब संकेत खुलेंगे।',
    peerHintsEmpty: 'अभी कोई सहपाठी संकेत नहीं है — यदि आपको समझ आ गया तो 1 पंक्ति साझा करें।',
    peerHintPlaceholder: 'सहपाठियों के लिए 1 वाक्य का संकेत लिखें (कोई नाम नहीं दिखेगा)…',
    peerHintSubmit: 'गुमनाम संकेत भेजें',
  },
}
