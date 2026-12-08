const DEFAULT_MODEL = 'gemini-2.5-flash';

export function isGeminiConfigured(env = process.env) {
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim());
}

function buildChallengePrompt({ topic, days, tone, platforms, startDate }) {
  return `You are a social media strategist creating a ${days}-day consistency challenge.
Topic / Goal: ${topic}
Tone: ${tone || 'authentic, concise, engaging'}
Target Platforms: ${platforms.join(', ')}
Start Date (ISO): ${startDate}

Generate exactly ${days} daily posts as a valid JSON array.
Each item in the JSON array MUST have these exact keys:
- "day": integer from 1 to ${days}
- "title": short catchy title (max 70 chars, also suitable as a YouTube Short/video title)
- "text": engaging post caption under 240 characters (fits X, Facebook, Instagram, YouTube description)
- "videoScript": concise 20-45 second short-form video script / hook + talking points for YouTube Shorts / Reels / X video
- "hashtags": array of 2 to 4 relevant hashtags (each starting with "#")

Return ONLY the JSON array with no markdown fences or extra text.`;
}

export async function generateChallengeWithGemini({
  topic,
  days = 20,
  tone = 'authentic, practical, builder-focused',
  platforms = ['x', 'facebook', 'instagram', 'youtube'],
  startDate = new Date().toISOString(),
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || DEFAULT_MODEL,
  fetchImpl = fetch
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is not configured. Add it to .env or use Template Plan mode.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: buildChallengePrompt({ topic, days, tone, platforms, startDate }) }]
        }
      ],
      generationConfig: {
        temperature: 0.8,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  const payload = await response.json();
  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Gemini API returned an empty response.');
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    parsed = JSON.parse(cleaned);
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Gemini API did not return a valid array of posts.');
  }

  return normalizeGeneratedPosts(parsed, { days, platforms, startDate });
}

export function generateTemplateChallenge({
  topic,
  days = 20,
  platforms = ['x', 'facebook', 'instagram', 'youtube'],
  startDate = new Date().toISOString()
}) {
  const cleanTopic = (topic || 'Build in Public Consistency Challenge').trim();
  const items = [];
  for (let i = 1; i <= days; i++) {
    items.push({
      day: i,
      title: `Day ${i}/${days}: ${cleanTopic.slice(0, 48)}`,
      text: `Day ${i} of ${days} — ${cleanTopic}. Showing up daily, shipping small wins, and documenting the journey.`,
      videoScript: `Hook (0-3s): "Day ${i} of my ${days}-day ${cleanTopic} challenge." Body (3-25s): Show today's concrete progress on screen. CTA (25-30s): "Follow along for Day ${i + 1}."`,
      hashtags: ['#ConsistencyChallenge', '#BuildInPublic', `#Day${i}`]
    });
  }
  return normalizeGeneratedPosts(items, { days, platforms, startDate });
}

export function normalizeGeneratedPosts(items, { days, platforms, startDate }) {
  const baseDate = new Date(startDate);
  if (Number.isNaN(baseDate.getTime())) {
    throw new Error('Invalid startDate');
  }

  return items.slice(0, days).map((item, idx) => {
    const dayNum = Number(item.day) || idx + 1;
    const scheduled = new Date(baseDate.getTime() + idx * 24 * 60 * 60 * 1000);
    const hashtags = Array.isArray(item.hashtags)
      ? item.hashtags.map((h) => (String(h).startsWith('#') ? String(h) : `#${h}`)).slice(0, 5)
      : [];

    return {
      id: `post-day${dayNum}-${Date.now().toString(36)}-${idx}`,
      day: dayNum,
      title: String(item.title || `Day ${dayNum}`).slice(0, 100),
      text: String(item.text || '').trim(),
      videoScript: String(item.videoScript || '').trim(),
      hashtags,
      platforms: Array.isArray(platforms) && platforms.length > 0 ? [...platforms] : ['x'],
      media: {
        type: 'none',
        localPath: '',
        publicUrl: ''
      },
      youtubePrivacy: process.env.YOUTUBE_DEFAULT_PRIVACY || 'private',
      scheduledAt: scheduled.toISOString(),
      status: 'pending',
      postedAt: null,
      results: {}
    };
  });
}
