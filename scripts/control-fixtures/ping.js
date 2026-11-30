// Basic smoke fixture: /ping and /status slash commands.
export default async (ctx) => {
  const session = await ctx.session();
  await session.run("ping");
  await session.run("status");
};
