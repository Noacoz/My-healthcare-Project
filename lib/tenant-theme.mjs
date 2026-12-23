export function getTenantThemeStyle(config, enabled) {
  if (!enabled) return undefined;
  const { primary, surface, accent } = config.identity.colors;
  return {
    "--tenant-primary": primary.background,
    "--tenant-primary-foreground": primary.foreground,
    "--tenant-surface": surface.background,
    "--tenant-surface-foreground": surface.foreground,
    "--tenant-accent": accent.background,
    "--tenant-accent-foreground": accent.foreground,
  };
}
