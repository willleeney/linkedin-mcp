import type { Page } from "playwright";
import { browserManager } from "./browser.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function autoScroll(page: Page, maxScrolls = 5): Promise<void> {
  for (let i = 0; i < maxScrolls; i++) {
    await page.evaluate(() => window.scrollBy(0, window.innerHeight));
    await page.waitForTimeout(1200 + Math.random() * 800);
  }
}

async function humanDelay(page: Page): Promise<void> {
  await page.waitForTimeout(800 + Math.random() * 1200);
}

// ---------------------------------------------------------------------------
// Get my profile slug
// ---------------------------------------------------------------------------

export async function getMyProfileSlug(): Promise<string> {
  const page = await browserManager.newPage();
  try {
    // /in/me/ redirects to your actual profile
    await page.goto("https://www.linkedin.com/in/me/", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(3000);

    const url = page.url();
    const match = url.match(/\/in\/([^/?]+)/);
    if (match) return match[1];

    throw new Error(
      "Could not determine your LinkedIn profile slug. Make sure you are logged in (run: npm run auth)."
    );
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Get my posts
// ---------------------------------------------------------------------------

export interface LinkedInPost {
  text: string;
  timestamp: string;
  likes: number;
  comments: number;
  reposts: number;
  postUrl: string;
}

export async function getMyPosts(
  profileSlug?: string,
  maxPosts = 10
): Promise<LinkedInPost[]> {
  const slug = profileSlug ?? (await getMyProfileSlug());
  const page = await browserManager.newPage();

  try {
    const url = `https://www.linkedin.com/in/${slug}/recent-activity/all/`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await humanDelay(page);

    // Scroll to load more posts
    const scrollCount = Math.ceil(maxPosts / 3);
    await autoScroll(page, scrollCount);

    const posts = await page.evaluate((limit: number) => {
      const results: Array<{
        text: string;
        timestamp: string;
        likes: number;
        comments: number;
        reposts: number;
        postUrl: string;
      }> = [];

      const containers = document.querySelectorAll<HTMLElement>(
        ".feed-shared-update-v2[data-urn]"
      );

      for (const container of containers) {
        if (results.length >= limit) break;

        // --- Post URL from data-urn ---
        const urn = container.getAttribute("data-urn") ?? "";
        if (!urn) continue;
        const postUrl = `https://www.linkedin.com/feed/update/${urn}/`;

        // --- Post text ---
        const textEl = container.querySelector(
          ".feed-shared-text, .update-components-text, .break-words"
        );
        const text = textEl?.textContent?.trim() ?? "";

        // --- Timestamp ---
        const timeEl = container.querySelector(
          ".update-components-actor__sub-description"
        );
        const timestamp = timeEl?.textContent?.trim() ?? "";

        // --- Likes (reactions) ---
        // The fallback number span has just the digit, e.g. "41"
        const likesEl = container.querySelector(
          ".social-details-social-counts__reactions .social-details-social-counts__social-proof-fallback-number"
        );
        let likes = 0;
        if (likesEl) {
          likes = parseInt(likesEl.textContent?.trim() ?? "0", 10) || 0;
        } else {
          // Fallback: try the reactions count button aria-label
          const btn = container.querySelector<HTMLElement>(
            ".social-details-social-counts__reactions button"
          );
          const aria = btn?.getAttribute("aria-label") ?? "";
          const m = aria.match(/(\d+)/);
          if (m) likes = parseInt(m[1], 10);
        }

        // --- Comments ---
        const commentsEl = container.querySelector(
          ".social-details-social-counts__comments button"
        );
        let comments = 0;
        if (commentsEl) {
          const ct = commentsEl.textContent?.trim() ?? "";
          const m = ct.match(/(\d+)/);
          if (m) comments = parseInt(m[1], 10);
        }

        // --- Reposts ---
        // Reposts show up as a separate social-counts__item with text like "1 repost"
        let reposts = 0;
        const countItems = container.querySelectorAll(
          ".social-details-social-counts__item"
        );
        for (const item of countItems) {
          const t = item.textContent?.trim().toLowerCase() ?? "";
          if (t.includes("repost")) {
            const m = t.match(/(\d+)/);
            if (m) reposts = parseInt(m[1], 10);
          }
        }

        if (text || urn) {
          results.push({ text, timestamp, likes, comments, reposts, postUrl });
        }
      }

      return results;
    }, maxPosts);

    await browserManager.saveState();
    return posts;
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Get likes on a specific post
// ---------------------------------------------------------------------------

export interface PostReaction {
  name: string;
  headline: string;
  reactionType: string;
  profileUrl: string | null;
}

export async function getPostLikes(postUrl: string): Promise<PostReaction[]> {
  const page = await browserManager.newPage();

  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await humanDelay(page);

    // Click the reactions count button to open the reactions modal
    const reactionsButton = page.locator(
      ".social-details-social-counts__reactions button"
    );
    await reactionsButton.first().click({ timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(3000);

    // Check if a full modal opened (artdeco-modal)
    const modalOpened = await page
      .locator(".artdeco-modal .social-details-reactors-tab-body")
      .isVisible()
      .catch(() => false);

    if (modalOpened) {
      // Scroll inside the modal to load more reactors
      const modalBody = page.locator(
        ".artdeco-modal .social-details-reactors-tab-body"
      );
      for (let i = 0; i < 5; i++) {
        await modalBody
          .evaluate((el) => el.scrollBy(0, 400))
          .catch(() => {});
        await page.waitForTimeout(1000);
      }
    }

    const reactions = await page.evaluate((hasModal: boolean) => {
      const results: Array<{
        name: string;
        headline: string;
        reactionType: string;
        profileUrl: string | null;
      }> = [];

      const reactionTypeMap: Record<string, string> = {
        PRAISE: "celebrate",
        EMPATHY: "love",
        INTEREST: "insightful",
        APPRECIATION: "support",
        ENTERTAINMENT: "funny",
        LIKE: "like",
      };

      if (hasModal) {
        // Full modal with detailed reactor info
        const items = document.querySelectorAll(
          ".artdeco-modal .artdeco-list__item"
        );
        for (const item of items) {
          const linkEl = item.querySelector<HTMLAnchorElement>(
            'a[href*="/in/"]'
          );
          const nameEl = item.querySelector(
            ".artdeco-entity-lockup__title span"
          );
          const name =
            nameEl?.textContent?.trim() ??
            linkEl?.textContent?.trim() ??
            "";
          if (!name) continue;

          const headlineEl = item.querySelector(
            ".artdeco-entity-lockup__subtitle"
          );
          const headline = headlineEl?.textContent?.trim() ?? "";

          const reactionImg = item.querySelector<HTMLImageElement>(
            "img[class*='reactions-icon']"
          );
          let reactionType = "like";
          if (reactionImg) {
            for (const [key, val] of Object.entries(reactionTypeMap)) {
              if (reactionImg.className.includes(key)) {
                reactionType = val;
                break;
              }
            }
          }

          results.push({
            name,
            headline,
            reactionType,
            profileUrl: linkEl?.href ?? null,
          });
        }
      } else {
        // Fallback: parse from facepile aria-labels
        const items = document.querySelectorAll(
          ".social-details-reactors-facepile__list-item"
        );
        for (const item of items) {
          const linkEl = item.querySelector<HTMLAnchorElement>(
            "a.social-details-reactors-facepile__profile-link"
          );
          const ariaLabel = linkEl?.getAttribute("aria-label") ?? "";
          // Format: "View Anna Dawson's  graphic link, reacted with PRAISE, graphic"
          const nameMatch = ariaLabel.match(/^View (.+?)(?:'s)?\s+graphic/i);
          const name = nameMatch?.[1]?.trim() ?? "";
          if (!name) continue;

          const typeMatch = ariaLabel.match(/reacted with (\w+)/i);
          const rawType = typeMatch?.[1] ?? "LIKE";
          const reactionType = reactionTypeMap[rawType] ?? "like";

          const reactionImg = item.querySelector<HTMLImageElement>(
            "img[class*='reactions-icon']"
          );
          if (!reactionType && reactionImg) {
            for (const [key, val] of Object.entries(reactionTypeMap)) {
              if (reactionImg.className.includes(key)) {
                break;
              }
            }
          }

          results.push({
            name,
            headline: "",
            reactionType,
            profileUrl: linkEl?.href ?? null,
          });
        }
      }

      return results;
    }, modalOpened);

    await browserManager.saveState();
    return reactions;
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Get comments on a specific post
// ---------------------------------------------------------------------------

export interface PostComment {
  author: string;
  authorHeadline: string;
  text: string;
  timestamp: string;
  likes: number;
  authorProfileUrl: string | null;
}

export async function getPostComments(
  postUrl: string
): Promise<PostComment[]> {
  const page = await browserManager.newPage();

  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await humanDelay(page);

    // Click the comments count to expand the comments section
    const commentsBtn = page.locator(
      ".social-details-social-counts__comments button"
    );
    await commentsBtn.first().click({ timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(2000);

    // Load more comments if available
    for (let i = 0; i < 3; i++) {
      const loadMore = page.locator(
        'button:has-text("Load more comments"), button:has-text("Show previous comments"), button[class*="show-prev"]'
      );
      const visible = await loadMore.first().isVisible().catch(() => false);
      if (!visible) break;
      await loadMore.first().click();
      await page.waitForTimeout(1500);
    }

    // Scroll to load lazy content
    await autoScroll(page, 2);

    const comments = await page.evaluate(() => {
      const results: Array<{
        author: string;
        authorHeadline: string;
        text: string;
        timestamp: string;
        likes: number;
        authorProfileUrl: string | null;
      }> = [];

      const commentEls = document.querySelectorAll(
        "article.comments-comment-entity"
      );

      for (const el of commentEls) {
        // Author name from the dedicated title span
        const nameEl = el.querySelector(
          ".comments-comment-meta__description-title"
        );
        const author = nameEl?.textContent?.trim() ?? "";
        if (!author) continue;

        // Author headline — parse from the description link's aria-label
        // Format: "View: Ross Bailey • 1st Professional Relationships & Partnerships at Scope Eyecare"
        const descLink = el.querySelector<HTMLAnchorElement>(
          "a.comments-comment-meta__description-container"
        );
        let authorHeadline = "";
        const ariaLabel = descLink?.getAttribute("aria-label") ?? "";
        const headlineMatch = ariaLabel.match(
          /(?:1st|2nd|3rd|\d+th)\s+(.+)$/i
        );
        if (headlineMatch) {
          authorHeadline = headlineMatch[1].trim();
        }

        // Comment text
        const textEl = el.querySelector(
          ".comments-comment-item__main-content"
        );
        const text = textEl?.textContent?.trim() ?? "";

        // Timestamp
        const timeEl = el.querySelector(
          "time, .comments-comment-item__timestamp"
        );
        const timestamp =
          timeEl?.getAttribute("datetime") ??
          timeEl?.textContent?.trim() ??
          "";

        // Like count on the comment
        const likeCountEl = el.querySelector(
          ".comments-comment-social-bar__reactions-count"
        );
        const likes =
          parseInt(likeCountEl?.textContent?.trim() ?? "0", 10) || 0;

        // Profile URL
        const profileLink = el.querySelector<HTMLAnchorElement>(
          'a[href*="/in/"]'
        );
        const authorProfileUrl = profileLink?.href ?? null;

        results.push({
          author,
          authorHeadline,
          text,
          timestamp,
          likes,
          authorProfileUrl,
        });
      }

      return results;
    });

    await browserManager.saveState();
    return comments;
  } finally {
    await page.close();
  }
}
