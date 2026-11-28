import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_MODEL = 'gemini-2.5-flash';

export function getEffectiveGeminiKey() {
  return (process.env.GEMINI_API_KEY || '').trim();
}

export function getGeminiStatus() {
  const key = getEffectiveGeminiKey();
  return {
    configured: Boolean(key),
    mode: key ? 'live' : 'demo',
    model: DEFAULT_MODEL,
  };
}

function getClient() {
  const key = getEffectiveGeminiKey();
  if (!key) return null;
  return new GoogleGenAI({ apiKey: key });
}

function safeJsonParse(text, fallback) {
  try {
    const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    return JSON.parse(cleaned);
  } catch {
    return fallback;
  }
}

export async function testGeminiConnection(overrideKey) {
  const client = getClient(overrideKey);
  if (!client) {
    return { ok: false, mode: 'demo', message: 'No Gemini API key provided. Running in Smart Local Demo mode.' };
  }
  try {
    const res = await client.models.generateContent({
      model: DEFAULT_MODEL,
      contents: 'Reply with exactly: NEXIS_GEMINI_READY',
    });
    return {
      ok: true,
      mode: 'live',
      model: DEFAULT_MODEL,
      message: `Connected to ${DEFAULT_MODEL} (${(res.text || '').trim().slice(0, 40)})`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'demo',
      message: err?.message || 'Failed to connect to Gemini API',
    };
  }
}

export async function composePost({ prompt, tone = 'insightful', existingDraft = '', apiKey }) {
  const client = getClient(apiKey);
  if (client) {
    try {
      const instruction = existingDraft
        ? `Rewrite and elevate this social media draft in a ${tone} tone. Keep it under 420 characters, punchy, authentic, and include 2-3 relevant #hashtags at the end.\n\nDraft:\n${existingDraft}\n\nExtra direction: ${prompt || 'Make it clearer and more engaging.'}`
        : `Write a compelling social media post for NEXIS (a tech, creator, and AI-forward community) in a ${tone} tone based on this prompt. Keep it under 420 characters and include 2-3 relevant #hashtags.\n\nPrompt: ${prompt}`;
      const response = await client.models.generateContent({
        model: DEFAULT_MODEL,
        contents: instruction,
      });
      return {
        text: (response.text || '').trim(),
        mode: 'live',
        model: DEFAULT_MODEL,
      };
    } catch (err) {
      console.warn('Gemini composePost fallback:', err.message);
    }
  }

  // Smart Local Demo Fallback
  const topic = (prompt || existingDraft || 'building modern full-stack web applications').trim();
  const cleanTopic = topic.replace(/^write a post about\s*/i, '').slice(0, 140);
  const templates = {
    insightful: `Been thinking deeply about ${cleanTopic}. The biggest unlock isn't just picking the newest stack—it's designing tight feedback loops, clean auth boundaries, and experiences that feel effortless at scale.\n\nWhat's one architectural lesson you learned the hard way? #engineering #webdev #buildinpublic`,
    technical: `Shipping update on ${cleanTopic}:\n• Cut latency with streamlined API & SQLite WAL queries\n• Hardened HTTP-only refresh token rotation\n• Integrated multimodal AI workflows directly into the composer\n\nClean primitives compound fast. #fullstack #architecture #ai`,
    witty: `Me: "I'll just tweak one small feature on ${cleanTopic}."\nAlso me at 2 AM: rewriting the feed ranking algorithm and adding an AI copilot.\n\nHonestly? Worth every line of code. #devlife #coding #nexis`,
    concise: `Focused on ${cleanTopic} today. Smaller surfaces, faster interactions, smarter defaults. Less noise, more signal. #tech #product #design`,
  };
  return {
    text: templates[tone] || templates.insightful,
    mode: 'demo',
    model: 'local-smart-fallback',
  };
}

export async function suggestHashtags({ content, apiKey }) {
  const client = getClient(apiKey);
  if (client) {
    try {
      const response = await client.models.generateContent({
        model: DEFAULT_MODEL,
        contents: `Return ONLY a JSON array of 5 concise lowercase hashtag strings (without #) relevant to this social post:\n\n"${content}"`,
      });
      const parsed = safeJsonParse(response.text || '[]', null);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          tags: parsed.map((t) => String(t).replace(/^#/, '').toLowerCase().replace(/[^a-z0-9_]/g, '')).filter(Boolean).slice(0, 6),
          mode: 'live',
          model: DEFAULT_MODEL,
        };
      }
    } catch (err) {
      console.warn('Gemini suggestHashtags fallback:', err.message);
    }
  }

  const lower = (content || '').toLowerCase();
  const candidates = [];
  if (lower.includes('ai') || lower.includes('gemini') || lower.includes('llm')) candidates.push('gemini', 'genai', 'aiengineering');
  if (lower.includes('react') || lower.includes('vite') || lower.includes('css') || lower.includes('ui')) candidates.push('reactjs', 'frontend', 'uidesign');
  if (lower.includes('node') || lower.includes('api') || lower.includes('jwt') || lower.includes('server')) candidates.push('nodejs', 'backend', 'security');
  if (lower.includes('nexis') || lower.includes('launch') || lower.includes('ship')) candidates.push('nexis', 'buildinpublic', 'productlaunch');
  const defaults = ['tech', 'webdev', 'innovation', 'opensource', 'software'];
  const merged = [...new Set([...candidates, ...defaults])].slice(0, 5);
  return { tags: merged, mode: 'demo', model: 'local-smart-fallback' };
}

export async function generateAltText({ imagePath, mimeType = 'image/png', context = '', apiKey }) {
  const client = getClient(apiKey);
  if (client && imagePath && fs.existsSync(imagePath)) {
    try {
      const bytes = fs.readFileSync(imagePath);
      const ext = path.extname(imagePath).toLowerCase();
      // Only send raster images directly if supported; SVG can be sent as text description
      if (ext === '.svg') {
        const svgText = bytes.toString('utf8').slice(0, 4000);
        const res = await client.models.generateContent({
          model: DEFAULT_MODEL,
          contents: `Write a concise, accessible 1-sentence alt-text description for this SVG graphic. Context: "${context}". SVG:\n${svgText}`,
        });
        return { altText: (res.text || '').trim(), mode: 'live', model: DEFAULT_MODEL };
      }
      const response = await client.models.generateContent({
        model: DEFAULT_MODEL,
        contents: [
          {
            inlineData: {
              mimeType,
              data: bytes.toString('base64'),
            },
          },
          `Write a clear, concise 1-sentence accessible alt-text description for this social media image.${context ? ` Post context: "${context}"` : ''}`,
        ],
      });
      return {
        altText: (response.text || '').trim(),
        mode: 'live',
        model: DEFAULT_MODEL,
      };
    } catch (err) {
      console.warn('Gemini generateAltText fallback:', err.message);
    }
  }

  return {
    altText: context
      ? `Visual media accompanying post: ${context.slice(0, 90)}`
      : 'Uploaded visual artwork shared on NEXIS social feed',
    mode: 'demo',
    model: 'local-smart-fallback',
  };
}

export async function analyzePost({ post, comments = [], apiKey }) {
  const client = getClient(apiKey);
  if (client) {
    try {
      const commentText = comments.map((c) => `@${c.author?.username || 'user'}: ${c.content}`).join('\n');
      const prompt = `Analyze this social media post and its discussion thread. Return ONLY valid JSON with keys:
{
  "summary": "2-sentence TL;DR",
  "sentiment": "Constructive | Enthusiastic | Analytical | Curious | Mixed",
  "keyTakeaways": ["point 1", "point 2", "point 3"],
  "suggestedReplies": ["short reply 1", "short reply 2", "short reply 3"]
}

Post by @${post.author?.username}: "${post.content}"
Comments (${comments.length}):
${commentText || 'No comments yet.'}`;

      const response = await client.models.generateContent({
        model: DEFAULT_MODEL,
        contents: prompt,
      });
      const parsed = safeJsonParse(response.text || '{}', null);
      if (parsed && parsed.summary) {
        return { ...parsed, mode: 'live', model: DEFAULT_MODEL };
      }
    } catch (err) {
      console.warn('Gemini analyzePost fallback:', err.message);
    }
  }

  const tags = (post.hashtags || []).map((t) => `#${t}`).join(', ');
  const commentCount = comments.length;
  return {
    summary: `@${post.author?.username || 'creator'} highlights ${post.content.slice(0, 110)}${post.content.length > 110 ? '...' : ''} ${commentCount > 0 ? `The thread currently has ${commentCount} community response${commentCount > 1 ? 's' : ''}.` : 'Discussion is open for early perspectives.'}`,
    sentiment: post.likesCount > 10 ? 'Enthusiastic' : 'Constructive',
    keyTakeaways: [
      tags ? `Core topics: ${tags}` : 'Focuses on practical engineering & product craft',
      `Engagement snapshot: ${post.likesCount || 0} likes, ${post.repostsCount || 0} reposts, ${commentCount} replies`,
      commentCount > 0 ? `Latest perspective from @${comments[comments.length - 1]?.author?.username || 'member'}` : 'Great opportunity to spark the first conversation',
    ],
    suggestedReplies: [
      'Love how cleanly this fits together—curious how you handled edge cases!',
      'This aligns closely with what we noticed in production recently. Great breakdown.',
      'Bookmarking this for reference. Would love to see a deeper follow-up post!',
    ],
    mode: 'demo',
    model: 'local-smart-fallback',
  };
}

export async function generateFeedPulse({ posts = [], trendingTags = [], apiKey }) {
  const client = getClient(apiKey);
  if (client && posts.length > 0) {
    try {
      const digest = posts.slice(0, 8).map((p) => `@${p.author?.username}: ${p.content} (${p.likesCount} likes)`).join('\n');
      const prompt = `Summarize the current pulse of this social feed into ONLY valid JSON:
{
  "headline": "Short punchy 6-8 word headline",
  "summary": "2-sentence overview of what builders and creators are talking about right now",
  "topThemes": ["theme 1", "theme 2", "theme 3"]
}
Trending hashtags: ${trendingTags.map((t) => '#' + t.tag).join(', ')}
Recent top posts:
${digest}`;

      const response = await client.models.generateContent({
        model: DEFAULT_MODEL,
        contents: prompt,
      });
      const parsed = safeJsonParse(response.text || '{}', null);
      if (parsed && parsed.headline) {
        return { ...parsed, mode: 'live', model: DEFAULT_MODEL };
      }
    } catch (err) {
      console.warn('Gemini generateFeedPulse fallback:', err.message);
    }
  }

  const topTagNames = trendingTags.slice(0, 3).map((t) => `#${t.tag}`);
  return {
    headline: 'AI Workflows & Full-Stack Craft Lead NEXIS',
    summary: `Conversations today center around ${topTagNames.join(', ') || '#ai, #fullstack, #design'}, with builders sharing production architecture insights, Gemini integrations, and interface polish.`,
    topThemes: topTagNames.length > 0 ? topTagNames : ['#nexis', '#gemini', '#fullstack'],
    mode: 'demo',
    model: 'local-smart-fallback',
  };
}

export async function answerMention({ post, comments = [], question, apiKey }) {
  const client = getClient(apiKey);
  if (client) {
    try {
      const history = comments.slice(-5).map((c) => `@${c.author?.username}: ${c.content}`).join('\n');
      const response = await client.models.generateContent({
        model: DEFAULT_MODEL,
        contents: `You are @gemini, the helpful AI assistant embedded inside the NEXIS social network. Keep your reply concise (2-4 sentences), friendly, accurate, and conversational.
Original post by @${post.author?.username}: "${post.content}"
Recent replies:
${history}
User asked: "${question}"`,
      });
      return {
        reply: (response.text || '').trim(),
        mode: 'live',
        model: DEFAULT_MODEL,
      };
    } catch (err) {
      console.warn('Gemini answerMention fallback:', err.message);
    }
  }

  return {
    reply: `Great question on @${post.author?.username}'s post! Looking at the thread context, the key takeaway is balancing clean developer ergonomics with reliable state & security boundaries. (Tip: Add a live Gemini API key in Settings → Gemini AI for real-time Gemini 2.5 Flash reasoning!)`,
    mode: 'demo',
    model: 'local-smart-fallback',
  };
}

export async function chatStudio({ messages = [], feedContext = '', userStats = {}, apiKey }) {
  const client = getClient(apiKey);
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';

  if (client) {
    try {
      const conversation = messages
        .slice(-8)
        .map((m) => `${m.role === 'user' ? 'User' : 'Gemini'}: ${m.content}`)
        .join('\n');
      const response = await client.models.generateContent({
        model: DEFAULT_MODEL,
        contents: `You are NEXIS Gemini Studio, an AI creative & analytics copilot inside the NEXIS Social Media Platform.
User stats: ${JSON.stringify(userStats)}
Current NEXIS feed highlights:
${feedContext}

Conversation:
${conversation}

Respond clearly using concise markdown bullet points when helpful.`,
      });
      return {
        reply: (response.text || '').trim(),
        mode: 'live',
        model: DEFAULT_MODEL,
      };
    } catch (err) {
      console.warn('Gemini chatStudio fallback:', err.message);
    }
  }

  return {
    reply: `Here's a smart NEXIS Studio breakdown for *"${lastUserMsg.slice(0, 80)}"*:\n\n• **Content Angle:** Pair a concrete engineering takeaway with a short visual or question to boost replies.\n• **Your Network Snapshot:** You have **${userStats.postsCount ?? 0}** posts and **${userStats.followersCount ?? 0}** followers—engaging in trending tags like \`#gemini\` and \`#fullstack\` can expand reach in the *For You* ranking.\n• **Next Action:** Try the **Draft with Gemini** button in the post composer, or mention \`@gemini\` in any thread!\n\n*(Running in Smart Local Demo mode — add a Gemini API key in Settings for live Gemini 2.5 Flash responses.)*`,
    mode: 'demo',
    model: 'local-smart-fallback',
  };
}
