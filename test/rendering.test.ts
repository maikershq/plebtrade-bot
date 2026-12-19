import { describe, expect, it } from "vitest";
import { renderDiscordEmbed, type DiscordEmbed } from "../src/core/render-discord";
import { renderTelegramHtml } from "../src/core/render-telegram";
import type { BotReply } from "../src/core/model";

function embedLength(embed: DiscordEmbed): number {
  return (
    (embed.title?.length ?? 0) +
    (embed.description?.length ?? 0) +
    (embed.footer?.text.length ?? 0) +
    (embed.fields ?? []).reduce(
      (total, field) => total + field.name.length + field.value.length,
      0,
    )
  );
}

describe("Telegram HTML rendering", () => {
  it("escapes every dynamic HTML context and adds platform links", () => {
    const reply: BotReply = {
      title: "<script>alert('x') & \"y\"</script>",
      summary: "a < b & c > d",
      fields: [
        {
          name: "<b>Name</b>",
          value: "<i>Value</i>\nsecond line",
          url: "https://pleb.trade/terminal?pool=abc",
        },
      ],
      footer: "<footer> & more",
      url: "https://pleb.trade/pump",
    };

    const html = renderTelegramHtml(reply);

    expect(html).not.toContain("<script>");
    expect(html).toContain(
      "&lt;script&gt;alert(&#39;x&#39;) &amp; &quot;y&quot;&lt;/script&gt;",
    );
    expect(html).toContain("a &lt; b &amp; c &gt; d");
    expect(html).toContain("<b>&lt;b&gt;Name&lt;/b&gt;</b>");
    expect(html).toContain("&lt;i&gt;Value&lt;/i&gt;\nsecond line");
    expect(html).toContain("&lt;footer&gt; &amp; more");
    expect(html).toContain(
      '<a href="https://pleb.trade/terminal?pool=abc">Open terminal</a>',
    );
    expect(html).toContain('<a href="https://pleb.trade/pump">Open on pleb.trade</a>');
  });

  it("omits unsafe reply and field URLs", () => {
    const html = renderTelegramHtml({
      title: "Safe",
      fields: [
        { name: "Field", value: "Value", url: "javascript:alert(1)" },
        { name: "Other", value: "Value", url: "data:text/html,hi" },
      ],
      url: "https://user:pass@pleb.trade/pump",
    });

    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:");
    expect(html).not.toContain("user:pass");
    expect(html).not.toContain("<a ");
  });

  it("uses at most eight fields", () => {
    const html = renderTelegramHtml({
      title: "Many fields",
      fields: Array.from({ length: 10 }, (_, index) => ({
        name: `Field ${index + 1}`,
        value: `Value ${index + 1}`,
      })),
    });

    expect(html).toContain("Field 8");
    expect(html).not.toContain("Field 9");
    expect(html).not.toContain("Field 10");
  });

  it("normalises whitespace and control characters", () => {
    const html = renderTelegramHtml({
      title: "  A\u0000  title  ",
      summary: "line   one\r\n\r\n\r\nline\t two",
      fields: [{ name: "  Name  ", value: "  one   two  " }],
      footer: "  foot\u0007er  ",
    });

    expect(html).toContain("<b>A title</b>");
    expect(html).not.toContain("\u0000");
    expect(html).not.toContain("\u0007");
    expect(html).toContain("line one\n\nline two");
    expect(html).toContain("<b>Name</b>\none two");
  });

  it("keeps a large reply inside 4096 characters with balanced tags", () => {
    const html = renderTelegramHtml({
      title: "Large reply",
      summary: "summary ".repeat(1000),
      fields: Array.from({ length: 8 }, (_, index) => ({
        name: `Long field ${index + 1}`,
        value: "<&> value ".repeat(1000),
      })),
      footer: "footer ".repeat(500),
      url: "https://pleb.trade/terminal?pool=abc",
    });

    expect(html.length).toBeLessThanOrEqual(4096);
    expect(html.length).toBeGreaterThan(2000);
    expect(html).not.toMatch(/<[^>]*$/);
    expect(html).toContain(
      '<a href="https://pleb.trade/terminal?pool=abc">Open on pleb.trade</a>',
    );
  });

  it("keeps field links when truncating", () => {
    const html = renderTelegramHtml({
      title: "Link",
      fields: [
        {
          name: "Field",
          value: "x".repeat(10_000),
          url: "https://pleb.trade/terminal?pool=abc",
        },
      ],
      url: "https://pleb.trade/pump",
    });

    expect(html.length).toBeLessThanOrEqual(4096);
    expect(html).toContain(
      '<a href="https://pleb.trade/terminal?pool=abc">Open terminal</a>',
    );
    expect(html).toContain('<a href="https://pleb.trade/pump">Open on pleb.trade</a>');
  });
});

describe("Discord embed rendering", () => {
  it("escapes Markdown metacharacters in all dynamic embed text", () => {
    const embed = renderDiscordEmbed({
      title: "*bold* _italic_ [link](https://x.test) `code` ~strike~ | > #",
      summary: "a_b *c* \\ slash",
      fields: [{ name: "**Name**", value: "[value](https://x.test)\n- list" }],
      footer: "`footer` _text_",
    });

    expect(embed.title).toContain("\\*bold\\*");
    expect(embed.title).toContain("\\_italic\\_");
    expect(embed.title).toContain("\\[link\\]\\(https://x.test\\)");
    expect(embed.title).toContain("\\`code\\`");
    expect(embed.description).toContain("a\\_b \\*c\\* \\\\ slash");
    expect(embed.fields?.[0]?.name).toBe("\\*\\*Name\\*\\*");
    expect(embed.fields?.[0]?.value).toContain("\\[value\\]\\(https://x.test\\)");
    expect(embed.fields?.[0]?.value).toContain("\n\\- list");
    expect(embed.footer?.text).toBe("\\`footer\\` \\_text\\_");
  });

  it("builds a compact embed with optional accent colour and footer", () => {
    const embed = renderDiscordEmbed({
      title: "Markets",
      summary: "Research data, not advice.",
      fields: [
        { name: "One", value: "Value one" },
        {
          name: "Two",
          value: "Value two",
          url: "https://pleb.trade/terminal?pool=abc",
        },
      ],
      footer: "Source: pleb.trade",
      url: "https://pleb.trade/pump",
      accentColor: 0x2563eb,
    });

    expect(embed).toMatchObject({
      title: "Markets",
      description: "Research data, not advice.",
      url: "https://pleb.trade/pump",
      color: 0x2563eb,
      footer: { text: "Source: pleb.trade" },
    });
    expect(embed.fields).toHaveLength(2);
    expect(embed.fields?.[0]).toEqual({
      name: "One",
      value: "Value one",
      inline: false,
    });
    expect(embed.fields?.[1]?.value).toContain(
      "[Open terminal](https://pleb.trade/terminal?pool=abc)",
    );
  });

  it("drops unsafe URLs and invalid accent colours", () => {
    const embed = renderDiscordEmbed({
      title: "Safe",
      fields: [{ name: "Field", value: "Value", url: "javascript:alert(1)" }],
      footer: "Footer",
      url: "https://user:pass@pleb.trade/pump",
      accentColor: 0x1000000,
    });

    expect(embed.url).toBeUndefined();
    expect(embed.color).toBeUndefined();
    expect(embed.fields?.[0]?.value).toBe("Value");
    expect(JSON.stringify(embed)).not.toContain("javascript:");
    expect(JSON.stringify(embed)).not.toContain("user:pass");
  });

  it("enforces field, title, per-field, and total Discord limits", () => {
    const embed = renderDiscordEmbed({
      title: "T".repeat(1000),
      summary: "S".repeat(10_000),
      fields: Array.from({ length: 12 }, (_, index) => ({
        name: `Field ${index + 1} ${"N".repeat(1000)}`,
        value: "*_[]()#".repeat(1000),
      })),
      footer: "F".repeat(3000),
      url: "https://pleb.trade/terminal?pool=abc",
    });

    expect(embed.title?.length ?? 0).toBeLessThanOrEqual(256);
    expect(embed.description?.length ?? 0).toBeLessThanOrEqual(4096);
    expect(embed.footer?.text.length ?? 0).toBeLessThanOrEqual(2048);
    expect(embed.fields?.length ?? 0).toBeLessThanOrEqual(8);
    for (const field of embed.fields ?? []) {
      expect(field.name.length).toBeLessThanOrEqual(256);
      expect(field.value.length).toBeLessThanOrEqual(1024);
      expect(field.inline).toBe(false);
    }
    expect(embedLength(embed)).toBeLessThanOrEqual(6000);
  });

  it("keeps the title and a usable body when input is very large", () => {
    const embed = renderDiscordEmbed({
      title: "Title",
      summary: "word ".repeat(5000),
      fields: Array.from({ length: 8 }, (_, index) => ({
        name: `Field ${index + 1}`,
        value: "field text ".repeat(500),
      })),
      footer: "Footer",
    });

    expect(embed.title).toBe("Title");
    expect(embedLength(embed)).toBeLessThanOrEqual(6000);
    expect(embed.description?.length ?? 0).toBeGreaterThan(0);
  });
});
