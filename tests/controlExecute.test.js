import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  CollapsibleBuilder,
  CollapsibleItemBuilder,
  ComponentType,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
} from "discord.js";
import {
  allText,
  componentToText,
  createSession,
  formatSummary,
  summarizePayload,
} from "../scripts/control/execute.js";
import { main as controlMain } from "../scripts/control-stancy.js";

function buildSampleV2Payload({
  header = "Status Header",
  section = "Section body",
  collapsibleLabel = "Advanced",
  collapsibleDesc = "Extra diagnostics",
  collapsibleBody = "Hidden collapsible detail",
  footer = "Footer note",
  ephemeral = false,
} = {}) {
  const sectionBuilder = new SectionBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(section))
    .setButtonAccessory(
      new ButtonBuilder()
        .setCustomId("demo:open")
        .setLabel("Open")
        .setStyle(ButtonStyle.Primary)
    );

  const collapsible = new CollapsibleBuilder().addItems(
    new CollapsibleItemBuilder()
      .setLabel(collapsibleLabel)
      .setDescription(collapsibleDesc)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(collapsibleBody))
  );

  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(header))
    .addSectionComponents(sectionBuilder)
    .addCollapsibleComponents(collapsible);

  return {
    flags: ephemeral
      ? MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      : MessageFlags.IsComponentsV2,
    components: [container, new TextDisplayBuilder().setContent(footer)],
  };
}

describe("control execute Components V2 extraction", () => {
  test("extracts text from nested Container, Section, TextDisplay, and Collapsible builders", () => {
    const payload = buildSampleV2Payload({ ephemeral: true });
    const summary = summarizePayload("reply", payload);

    expect(summary.componentsV2).toBe(true);
    expect(summary.visibility).toBe("ephemeral");
    expect(summary.components).toBe(2);
    expect(summary.componentText).toEqual([
      "Status Header",
      "Section body",
      "Advanced",
      "Extra diagnostics",
      "Hidden collapsible detail",
      "Footer note",
    ]);
    expect(summary.text).toBe(
      "Status Header\nSection body\nAdvanced\nExtra diagnostics\nHidden collapsible detail\nFooter note"
    );
  });

  test("extracts text from plain JSON Components V2 structures", () => {
    const plainPayload = {
      flags: MessageFlags.IsComponentsV2,
      components: [
        {
          type: ComponentType.Container,
          components: [
            { type: ComponentType.TextDisplay, content: "Plain header" },
            {
              type: ComponentType.Section,
              components: [
                { type: ComponentType.TextDisplay, content: "Plain section" },
              ],
            },
            {
              type: ComponentType.Collapsible,
              items: [
                {
                  label: "Plain fold",
                  description: "Plain summary",
                  components: [
                    { type: ComponentType.TextDisplay, content: "Plain inside" },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const summary = summarizePayload("channelPost", plainPayload);
    expect(summary.componentsV2).toBe(true);
    expect(summary.text).toBe(
      "Plain header\nPlain section\nPlain fold\nPlain summary\nPlain inside"
    );
  });

  test("preserves legacy embed extraction and leaves V1 action rows without text", () => {
    const embed = new EmbedBuilder()
      .setTitle("Legacy Title")
      .setDescription("Legacy body")
      .addFields({ name: "Key", value: "Value" })
      .setFooter({ text: "Legacy footer" });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("ping:again")
        .setLabel("Again")
        .setStyle(ButtonStyle.Secondary)
    );

    const embedSummary = summarizePayload("reply", {
      embeds: [embed],
      components: [row],
    });
    expect(embedSummary.componentsV2).toBe(false);
    expect(embedSummary.text).toBeNull();
    expect(embedSummary.componentText).toEqual([]);
    expect(embedSummary.embeds).toEqual([
      "Legacy Title | Legacy body | Key: Value | Legacy footer",
    ]);
    expect(componentToText(row)).toEqual([]);
  });
});

describe("control execute message edits and summary output", () => {
  test("captures Components V2 replies, channel posts, message edits, and legacy embeds in summaries and allText", async () => {
    const results = [];
    const session = await createSession({}, results);
    try {
      let postedMsg = null;
      session.client.slash_commands.set("v2demo", {
        conf: { permLevel: "User" },
        async execute(interaction) {
          postedMsg = await interaction.channel.send(
            buildSampleV2Payload({
              header: "Initial channel post",
              collapsibleBody: "Collapsible post body",
            })
          );
          await postedMsg.edit(
            buildSampleV2Payload({
              header: "Same-step edited post",
              collapsibleBody: "Edited collapsible secret",
            })
          );
          await interaction.reply(
            buildSampleV2Payload({
              header: "V2 Reply Header",
              collapsibleBody: "Reply collapsible text",
              ephemeral: true,
            })
          );
        },
        async button(interaction) {
          await interaction.message.edit({
            embeds: [
              new EmbedBuilder()
                .setTitle("Edited Legacy Embed")
                .setDescription("Updated via button"),
            ],
          });
          await interaction.reply({ content: "Button handled", flags: MessageFlags.Ephemeral });
        },
      });

      const first = await session.run("v2demo");
      expect(first.posts).toHaveLength(1);
      expect(first.posts[0].text).toContain("Initial channel post");
      expect(first.posts[0].text).toContain("Collapsible post body");
      expect(first.edits).toHaveLength(1);
      expect(first.edits[0].id).toBe(postedMsg.id);
      expect(first.edits[0].text).toContain("Same-step edited post");
      expect(first.edits[0].text).toContain("Edited collapsible secret");
      expect(first.replies[0].text).toContain("V2 Reply Header");
      expect(first.replies[0].text).toContain("Reply collapsible text");

      const second = await session.button("v2demo:update", {
        messageId: postedMsg.id,
      });
      expect(second.posts).toHaveLength(0);
      expect(second.edits).toHaveLength(1);
      expect(second.edits[0].embeds).toEqual([
        "Edited Legacy Embed | Updated via button",
      ]);

      const combined = allText(results);
      expect(combined).toContain("Initial channel post");
      expect(combined).toContain("Collapsible post body");
      expect(combined).toContain("Edited collapsible secret");
      expect(combined).toContain("Reply collapsible text");
      expect(combined).toContain("Edited Legacy Embed");

      const formattedFirst = formatSummary(first);
      expect(formattedFirst).toContain("channel post msg-1:");
      expect(formattedFirst).toContain("v2, 2 V2 component(s)");
      expect(formattedFirst).toContain("message edit msg-1:");
      expect(formattedFirst).toContain("Same-step edited post");

      const formattedSecond = formatSummary(second);
      expect(formattedSecond).toContain("message edit msg-1:");
      expect(formattedSecond).toContain("Edited Legacy Embed | Updated via button");
    } finally {
      session.cleanup();
    }
  });

  test("control CLI execute --contains matches nested V2 collapsible text across replies, posts, and edits", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "control-v2-fixture-"));
    const fixturePath = path.join(tmpDir, "v2-fixture.js");
    const discordImport = import.meta.resolve("discord.js");
    fs.writeFileSync(
      fixturePath,
      `import {
  CollapsibleBuilder,
  CollapsibleItemBuilder,
  ContainerBuilder,
  MessageFlags,
  TextDisplayBuilder,
} from ${JSON.stringify(discordImport)};

export default async (ctx) => {
  const session = await ctx.session();
  session.client.slash_commands.set("v2cli", {
    conf: { permLevel: "User" },
    async execute(interaction) {
      const msg = await interaction.channel.send({
        flags: MessageFlags.IsComponentsV2,
        components: [
          new ContainerBuilder().addCollapsibleComponents(
            new CollapsibleBuilder().addItems(
              new CollapsibleItemBuilder()
                .setLabel("Post Fold")
                .addTextDisplayComponents(
                  new TextDisplayBuilder().setContent("post-collapsible-needle")
                )
            )
          ),
        ],
      });
      await msg.edit({
        flags: MessageFlags.IsComponentsV2,
        components: [
          new ContainerBuilder().addCollapsibleComponents(
            new CollapsibleBuilder().addItems(
              new CollapsibleItemBuilder()
                .setLabel("Edit Fold")
                .addTextDisplayComponents(
                  new TextDisplayBuilder().setContent("edit-collapsible-needle")
                )
            )
          ),
        ],
      });
      await interaction.reply({
        flags: MessageFlags.IsComponentsV2,
        components: [
          new ContainerBuilder().addTextDisplayComponents(
            new TextDisplayBuilder().setContent("reply-v2-needle")
          ),
        ],
      });
    },
  });
  await session.run("v2cli");
};
`
    );

    const originalLog = console.log;
    const originalError = console.error;
    console.log = () => {};
    console.error = () => {};
    try {
      expect(
        await controlMain(["execute", fixturePath, "--contains", "reply-v2-needle"])
      ).toBe(0);
      expect(
        await controlMain([
          "execute",
          fixturePath,
          "--contains",
          "post-collapsible-needle",
        ])
      ).toBe(0);
      expect(
        await controlMain([
          "execute",
          fixturePath,
          "--contains",
          "edit-collapsible-needle",
        ])
      ).toBe(0);
      expect(
        await controlMain(["execute", fixturePath, "--contains", "missing-needle"])
      ).toBe(1);
    } finally {
      console.log = originalLog;
      console.error = originalError;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
