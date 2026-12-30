/**
 * API-equivalent reference pricing ($ per 1M tokens).
 * Used to estimate equivalent API value and prompt cache savings.
 */

export const MODEL_PRICING = [
  // Google Gemini 4
  { match: /gemini.*(carbon|argon)/i, label: 'Gemini 4 Carbon/Argon', inputPer1M: 4.0, cacheReadPer1M: 0.2, outputPer1M: 20.0 },
  { match: /gemini.*neon/i, label: 'Gemini 4 Neon', inputPer1M: 3.0, cacheReadPer1M: 0.15, outputPer1M: 15.0 },
  { match: /gemini.*helium/i, label: 'Gemini 4 Helium', inputPer1M: 2.0, cacheReadPer1M: 0.1, outputPer1M: 10.0 },
  { match: /gemini.*hydrogen/i, label: 'Gemini 4 Hydrogen', inputPer1M: 1.5, cacheReadPer1M: 0.075, outputPer1M: 7.5 },
  { match: /orchestrator.*carbon/i, label: 'Orchestrator (Carbon)', inputPer1M: 4.0, cacheReadPer1M: 0.2, outputPer1M: 20.0 },
  { match: /orchestrator/i, label: 'Orchestrator (Neon)', inputPer1M: 3.0, cacheReadPer1M: 0.15, outputPer1M: 15.0 },

  // Google Gemini 3.x
  { match: /gemini.*3(\.\d+)?.*pro/i, label: 'Gemini 3 Pro', inputPer1M: 2.0, cacheReadPer1M: 0.2, outputPer1M: 12.0 },
  { match: /gemini.*3(\.\d+)?.*flash.*lite/i, label: 'Gemini 3 Flash-Lite', inputPer1M: 0.3, cacheReadPer1M: 0.03, outputPer1M: 2.5 },
  { match: /gemini.*3(\.\d+)?.*flash/i, label: 'Gemini 3 Flash', inputPer1M: 0.75, cacheReadPer1M: 0.075, outputPer1M: 3.75 },

  // Google Gemini 2.5
  { match: /gemini.*2\.5.*pro/i, label: 'Gemini 2.5 Pro', inputPer1M: 1.25, cacheReadPer1M: 0.125, outputPer1M: 10.0 },
  { match: /gemini.*2\.5.*flash.*lite/i, label: 'Gemini 2.5 Flash-Lite', inputPer1M: 0.1, cacheReadPer1M: 0.01, outputPer1M: 0.4 },
  { match: /gemini.*2\.5.*flash/i, label: 'Gemini 2.5 Flash', inputPer1M: 0.3, cacheReadPer1M: 0.03, outputPer1M: 2.5 },

  // Anthropic Claude
  { match: /claude.*opus.*5\.5|opus[- ]5\.5/i, label: 'Claude Opus 5.5', inputPer1M: 4.0, cacheReadPer1M: 0.2, outputPer1M: 20.0 },
  { match: /claude.*opus.*(5|4\.[5-9])|opus[- ](5|4\.[5-9])/i, label: 'Claude Opus 4.5-5', inputPer1M: 5.0, cacheReadPer1M: 0.5, outputPer1M: 25.0 },
  { match: /claude.*opus/i, label: 'Claude Opus', inputPer1M: 15.0, cacheReadPer1M: 1.5, outputPer1M: 75.0 },
  { match: /claude.*sonnet.*5\.5|sonnet[- ]5\.5/i, label: 'Claude Sonnet 5.5', inputPer1M: 2.0, cacheReadPer1M: 0.1, outputPer1M: 10.0 },
  { match: /claude.*sonnet.*5|sonnet[- ]5/i, label: 'Claude Sonnet 5', inputPer1M: 2.0, cacheReadPer1M: 0.2, outputPer1M: 10.0 },
  { match: /claude.*sonnet/i, label: 'Claude Sonnet 4.x', inputPer1M: 3.0, cacheReadPer1M: 0.3, outputPer1M: 15.0 },
  { match: /claude.*haiku.*5\.5|haiku[- ]5\.5/i, label: 'Claude Haiku 5.5', inputPer1M: 0.1, cacheReadPer1M: 0.01, outputPer1M: 0.5 },
  { match: /claude.*haiku/i, label: 'Claude Haiku', inputPer1M: 0.8, cacheReadPer1M: 0.08, outputPer1M: 4.0 },

  // OpenAI GPT
  { match: /gpt-5.*nano/i, label: 'GPT-5 Nano', inputPer1M: 0.05, cacheReadPer1M: 0.01, outputPer1M: 0.4 },
  { match: /gpt-5.*mini/i, label: 'GPT-5 Mini', inputPer1M: 0.25, cacheReadPer1M: 0.025, outputPer1M: 2.0 },
  { match: /gpt-5/i, label: 'GPT-5', inputPer1M: 1.25, cacheReadPer1M: 0.125, outputPer1M: 10.0 },
];

const FALLBACK_PRICING = {
  label: 'Default Estimate',
  inputPer1M: 2.0,
  cacheReadPer1M: 0.2,
  outputPer1M: 10.0,
};

export function resolvePricing(modelName, responseModel = '') {
  const combined = `${modelName || ''} ${responseModel || ''}`.trim();
  for (const entry of MODEL_PRICING) {
    if (entry.match.test(combined)) return entry;
  }
  return FALLBACK_PRICING;
}

export function estimateCost({ model, responseModel, inputTokens = 0, cacheReadTokens = 0, outputTokens = 0 }) {
  const rate = resolvePricing(model, responseModel);
  const uncachedCost = (inputTokens * rate.inputPer1M) / 1e6;
  const cacheCost = (cacheReadTokens * rate.cacheReadPer1M) / 1e6;
  const outputCost = (outputTokens * rate.outputPer1M) / 1e6;
  const totalCost = uncachedCost + cacheCost + outputCost;
  const cacheSavings = (cacheReadTokens * Math.max(0, rate.inputPer1M - rate.cacheReadPer1M)) / 1e6;
  return {
    rateLabel: rate.label,
    inputPer1M: rate.inputPer1M,
    cacheReadPer1M: rate.cacheReadPer1M,
    outputPer1M: rate.outputPer1M,
    uncachedCost,
    cacheCost,
    outputCost,
    totalCost,
    cacheSavings,
  };
}
