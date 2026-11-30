import { AutoTokenizer } from '@xenova/transformers';
import { logger } from './logger';

// Cache for loaded tokenizers and in-flight load promises (prevents duplicate concurrent downloads)
const tokenizerCache = new Map<string, any>();
const inflightTokenizerLoads = new Map<string, Promise<any>>();
const failedTokenizerCooldowns = new Map<string, number>();

const FAILURE_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes before retrying a failed tokenizer download
const FALLBACK_TOKENIZER = 'Xenova/gpt-4';

/**
 * Maps model IDs to their matching tokenizer families in transformers.js.
 */
const getTokenizerName = (modelId: string): string => {
    const id = modelId.toLowerCase();
    if (id.includes('qwen')) return 'Xenova/Qwen1.5-0.5B';
    if (id.includes('deepseek')) return 'Xenova/deepseek-coder-1.3b-base';
    if (id.includes('gemma')) return 'Xenova/gemma-tokenizer';
    if (id.includes('phi-3') || id.includes('phi3')) return 'Xenova/llama-tokenizer';
    if (id.includes('phi')) return 'Xenova/gpt-4';
    if (id.includes('llama-3') || id.includes('llama3')) return 'Xenova/llama-3-tokenizer';
    if (id.includes('llama-2') || id.includes('llama2') || id.includes('llama')) return 'Xenova/llama-tokenizer';
    if (id.includes('mistral') || id.includes('mixtral')) return 'Xenova/mistral-tokenizer';
    if (id.includes('claude')) return 'Xenova/claude-tokenizer';
    if (id.includes('gpt-4') || id.includes('gpt-3.5') || id.includes('gemini') || id.includes('o1') || id.includes('o3')) {
        return FALLBACK_TOKENIZER;
    }
    return FALLBACK_TOKENIZER;
};

const loadTokenizer = async (tokenizerName: string): Promise<any> => {
    const cached = tokenizerCache.get(tokenizerName);
    if (cached) return cached;

    const failedUntil = failedTokenizerCooldowns.get(tokenizerName);
    if (failedUntil && failedUntil > Date.now()) {
        throw new Error(`Tokenizer ${tokenizerName} is in cooldown after a recent load failure.`);
    }

    const inflight = inflightTokenizerLoads.get(tokenizerName);
    if (inflight) return inflight;

    const loadPromise = (async () => {
        logger.info(`Loading tokenizer: ${tokenizerName}`);
        const loaded = await AutoTokenizer.from_pretrained(tokenizerName);
        tokenizerCache.set(tokenizerName, loaded);
        failedTokenizerCooldowns.delete(tokenizerName);
        return loaded;
    })()
        .catch((err) => {
            failedTokenizerCooldowns.set(tokenizerName, Date.now() + FAILURE_COOLDOWN_MS);
            throw err;
        })
        .finally(() => {
            inflightTokenizerLoads.delete(tokenizerName);
        });

    inflightTokenizerLoads.set(tokenizerName, loadPromise);
    return loadPromise;
};

/**
 * Precise local token counting service with concurrent load deduplication
 * and graceful fallback to heuristic estimation when offline.
 */
export const countTokens = async (text: string, modelId: string): Promise<{ count: number; verified: boolean }> => {
    if (!text) return { count: 0, verified: true };

    const tokenizerName = getTokenizerName(modelId);

    try {
        let tokenizer: any;
        try {
            tokenizer = await loadTokenizer(tokenizerName);
        } catch (primaryErr) {
            if (tokenizerName !== FALLBACK_TOKENIZER) {
                logger.warn(`Tokenizer ${tokenizerName} unavailable (${primaryErr}). Trying fallback ${FALLBACK_TOKENIZER}.`);
                tokenizer = await loadTokenizer(FALLBACK_TOKENIZER);
            } else {
                throw primaryErr;
            }
        }

        const tokens = await tokenizer.encode(text);
        return { count: tokens.length, verified: true };
    } catch (error) {
        logger.warn(`Failed to use precise tokenizer ${tokenizerName}: ${error}. Falling back to heuristic.`);
        return { count: Math.ceil(text.length / 3.5), verified: false };
    }
};
