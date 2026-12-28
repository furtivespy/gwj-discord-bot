import { describe, expect, test } from "bun:test";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  CollapsibleBuilder,
  CollapsibleItemBuilder,
  ComponentType,
  ContainerBuilder,
  MessageFlags,
  MessageFlagsBitField,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
} from "discord.js";
import {
  MAX_COLLAPSIBLE_DESCRIPTION,
  MAX_COLLAPSIBLE_LABEL,
  MAX_MESSAGE_FILES,
  MAX_V2_COMPONENTS,
  MAX_V2_TEXT_CHARS,
  allocateTextBudgets,
  countV2Components,
  countV2TextDisplayChars,
  hasComponentsV2Flag,
  isHttpUrl,
  toPlainComponent,
  truncateLines,
  truncateText,
  walkV2Components,
} from "../src/util/discordV2.js";

describe("discordV2 constants", () => {
  test("exports Discord Components V2 limits", () => {
    expect(MAX_V2_TEXT_CHARS).toBe(4000);
    expect(MAX_V2_COMPONENTS).toBe(40);
    expect(MAX_MESSAGE_FILES).toBe(10);
    expect(MAX_COLLAPSIBLE_LABEL).toBe(100);
    expect(MAX_COLLAPSIBLE_DESCRIPTION).toBe(100);
  });
});

describe("truncateText", () => {
  test("keeps text within limit and truncates longer text with ellipsis", () => {
    expect(truncateText("hello", 10)).toBe("hello");
    expect(truncateText("hello", 5)).toBe("hello");
    expect(truncateText("hello world", 8)).toBe("hello...");
    expect(truncateText("hello", 3)).toBe("hel");
    expect(truncateText("hello", 0)).toBe("");
    expect(truncateText(null, 5)).toBe("");
  });
});

describe("truncateLines", () => {
  test("truncates on whole-line boundaries and appends omitted count", () => {
    const lines = [
      "<t:1700000000:R> Event A",
      "<t:1700000100:R> Event B",
      "<t:1700000200:R> Event C",
    ];
    const full = lines.join("\n");
    expect(truncateLines(lines, full.length)).toBe(full);

    const truncated = truncateLines(lines, 42);
    expect(truncated).toBe("<t:1700000000:R> Event A\n… and 2 more");
    expect(truncated.length).toBeLessThanOrEqual(42);
  });

  test("handles tiny budgets and empty inputs safely", () => {
    expect(truncateLines([], 20)).toBe("");
    expect(truncateLines("line1\nline2", 0)).toBe("");
    const fallback = truncateLines(["very long first line", "second line"], 14);
    expect(fallback).toBe("… and 2 more");
    expect(truncateLines(["very long first line"], 5)).toBe("… ...");
  });
});

describe("allocateTextBudgets", () => {
  test("preserves short sections and splits remaining budget across long ones", () => {
    const sections = [
      { id: "short", text: "Hello" },
      { id: "longA", text: "A".repeat(40) },
      { id: "longB", text: "B".repeat(40) },
    ];
    const result = allocateTextBudgets(sections, 35);
    expect(result.map((s) => s.id)).toEqual(["short", "longA", "longB"]);
    expect(result[0].text).toBe("Hello");
    expect(result[1].text.length).toBe(15);
    expect(result[2].text.length).toBe(15);
    const total = result.reduce((sum, s) => sum + s.text.length, 0);
    expect(total).toBeLessThanOrEqual(35);
  });

  test("supports lineBoundary truncation and ignores blank sections", () => {
    const sections = [
      { id: "blank", text: "   " },
      { id: "list", text: "alpha\nbeta\ngamma\ndelta", lineBoundary: true },
    ];
    const result = allocateTextBudgets(sections, 20);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("list");
    expect(result[0].text).toBe("alpha\n… and 3 more");
    expect(allocateTextBudgets(sections, 0)).toEqual([]);
  });
});

describe("component walking and counting", () => {
  test("counts nested Container, Section, accessory, TextDisplay, Separator, and Collapsible components", () => {
    const section = new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent("Section body"))
      .setButtonAccessory(
        new ButtonBuilder()
          .setCustomId("btn:1")
          .setLabel("Action")
          .setStyle(ButtonStyle.Secondary)
      );

    const collapsible = new CollapsibleBuilder().addItems(
      new CollapsibleItemBuilder()
        .setLabel("Details")
        .setDescription("More info")
        .addTextDisplayComponents(new TextDisplayBuilder().setContent("Hidden text"))
    );

    const container = new ContainerBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent("Header"))
      .addSeparatorComponents(new SeparatorBuilder())
      .addSectionComponents(section)
      .addCollapsibleComponents(collapsible);

    const components = [container, new TextDisplayBuilder().setContent("Footer")];

    // Container (1) + Header TextDisplay (2) + Separator (3) + Section (4)
    // + Section TextDisplay (5) + Button accessory (6) + Collapsible (7)
    // + Hidden TextDisplay (8) + Footer TextDisplay (9)
    expect(countV2Components(components)).toBe(9);
    expect(countV2TextDisplayChars(components)).toBe(
      "Header".length +
        "Section body".length +
        "Hidden text".length +
        "Footer".length
    );

    const types = [];
    walkV2Components(components, (comp) => types.push(comp.type));
    expect(types).toContain(ComponentType.Container);
    expect(types).toContain(ComponentType.Section);
    expect(types).toContain(ComponentType.Button);
    expect(types).toContain(ComponentType.Collapsible);
    expect(types).toContain(ComponentType.TextDisplay);
  });

  test("detects payloads at or over the 40-component and 4,000-char V2 limits", () => {
    const atComponentLimit = Array.from({ length: MAX_V2_COMPONENTS }, (_, i) => ({
      type: ComponentType.TextDisplay,
      content: `Item ${i}`,
    }));
    expect(countV2Components(atComponentLimit)).toBe(MAX_V2_COMPONENTS);

    const overComponentLimit = [
      ...atComponentLimit,
      { type: ComponentType.TextDisplay, content: "One too many" },
    ];
    expect(countV2Components(overComponentLimit)).toBeGreaterThan(MAX_V2_COMPONENTS);

    const atCharLimit = [
      { type: ComponentType.TextDisplay, content: "a".repeat(2500) },
      { type: ComponentType.TextDisplay, content: "b".repeat(1500) },
    ];
    expect(countV2TextDisplayChars(atCharLimit)).toBe(MAX_V2_TEXT_CHARS);

    const overCharLimit = [
      ...atCharLimit,
      { type: ComponentType.TextDisplay, content: "!" },
    ];
    expect(countV2TextDisplayChars(overCharLimit)).toBeGreaterThan(MAX_V2_TEXT_CHARS);
  });

  test("toPlainComponent falls back to builder data when toJSON throws", () => {
    const brokenBuilder = {
      toJSON() {
        throw new Error("incomplete builder");
      },
      data: { type: ComponentType.TextDisplay, content: "fallback" },
    };
    expect(toPlainComponent(brokenBuilder)).toEqual({
      type: ComponentType.TextDisplay,
      content: "fallback",
      components: undefined,
      items: undefined,
      accessory: undefined,
    });
    expect(toPlainComponent(null)).toBeNull();
  });

  test("counts ActionRow and child Button components", () => {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("ping:again")
        .setLabel("Again")
        .setStyle(ButtonStyle.Primary)
    );
    expect(countV2Components([row])).toBe(2);
    expect(countV2TextDisplayChars([row])).toBe(0);
  });
});

describe("hasComponentsV2Flag", () => {
  test("detects MessageFlags.IsComponentsV2 across BitField, number, bigint, and array forms", () => {
    expect(
      hasComponentsV2Flag({
        flags: new MessageFlagsBitField([MessageFlags.IsComponentsV2]),
      })
    ).toBe(true);
    expect(hasComponentsV2Flag({ flags: MessageFlags.IsComponentsV2 })).toBe(true);
    expect(
      hasComponentsV2Flag({
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
      })
    ).toBe(true);
    expect(
      hasComponentsV2Flag({ flags: BigInt(MessageFlags.IsComponentsV2) })
    ).toBe(true);
    expect(
      hasComponentsV2Flag({
        flags: [MessageFlags.Ephemeral, MessageFlags.IsComponentsV2],
      })
    ).toBe(true);

    expect(hasComponentsV2Flag({ flags: MessageFlags.Ephemeral })).toBe(false);
    expect(hasComponentsV2Flag({ flags: [MessageFlags.Ephemeral] })).toBe(false);
    expect(hasComponentsV2Flag({})).toBe(false);
    expect(hasComponentsV2Flag(null)).toBe(false);
  });
});

describe("isHttpUrl", () => {
  test("accepts http/https URLs and rejects other schemes or invalid strings", () => {
    expect(isHttpUrl("https://example.com/path")).toBe(true);
    expect(isHttpUrl("http://localhost:3000")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("not a url")).toBe(false);
    expect(isHttpUrl("")).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });
});
