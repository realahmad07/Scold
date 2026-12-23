'use strict';
(function attachTaskRouting(root) {
  const GREETINGS = /^(?:(?:(?:hi|hello|hey|hiya|howdy)(?:\s+there)?|good morning|good afternoon|good evening|what's up|whats up|how are you|how's it going|hows it going|thanks|thank you|thx|ok|okay|got it|great|cool|bye|goodbye)[\s,!.?]*)+$/i;
  const GREETING_PREFIX = /^(?:hi|hello|hey|hiya|howdy)(?:\s+there)?[\s,!.:-]+/i;
  const DESKTOP_INTENT = /\b(?:on my screen|look at (?:my )?screen|inspect (?:my )?screen|current window|selected window|full desktop|full[- ]control|desktop control|computer control|use my computer|use my pc|control my (?:computer|pc)|take control of my (?:computer|pc)|click (?:at|on|the)|double[- ]click|right[- ]click|drag (?:from|the)|move (?:the )?mouse|move (?:the )?cursor|scroll (?:up|down|left|right)|type into (?:the )?(?:app|window|field)|press (?:the )?(?:ctrl|control|alt|shift|windows|win|enter|escape|tab|f[0-9])|switch (?:between )?(?:apps|windows)|interact with (?:the )?(?:open )?(?:app|window)|on the desktop)\b/i;
  const BROWSER_INTENT = /\b(?:youtube|video|song|music|spotify|browser|chrome|google search|search the web|search online|browse|website|webpage|web page|url|internet|bing|google it|play (?:the )?(?:song|music|video))\b/i;

  function cleanPrompt(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }
  function classifyTaskIntent(value) {
    const prompt = cleanPrompt(value);
    if (!prompt || GREETINGS.test(prompt)) return 'conversation';
    const withoutGreeting = prompt.replace(GREETING_PREFIX, '').trim();
    if (!withoutGreeting || GREETINGS.test(withoutGreeting)) return 'conversation';
    if (DESKTOP_INTENT.test(withoutGreeting)) return 'desktop';
    if (BROWSER_INTENT.test(withoutGreeting)) return 'browser';
    return 'tools';
  }
  function routeTask(value, selectedMethod = 'tools') {
    const intent = classifyTaskIntent(value);
    if (intent === 'conversation') return 'conversation';
    if (intent === 'desktop' && selectedMethod === 'screen') return 'screen';
    return 'tools';
  }
  function conversationReply(value) {
    const prompt = cleanPrompt(value).toLowerCase();
    if (/^(?:thanks|thank you|thx)\b/.test(prompt)) return "You're welcome. What would you like to work on next?";
    if (/how are you|how's it going|hows it going|what's up|whats up/.test(prompt)) return "I'm ready to help. What would you like to work on?";
    if (/^(?:bye|goodbye)\b/.test(prompt)) return "See you later. I'll be here when you need me.";
    return "Hi! What would you like to work on?";
  }
  root.ScoldTaskRouting = Object.freeze({ classifyTaskIntent, routeTask, conversationReply });
})(window);
