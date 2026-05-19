import fs from 'fs-extra';
import path from 'path';
import { execSync } from 'child_process';

const DOCGEN_MODE = process.env.DOCGEN_MODE || 'dev';
const DOCGEN_OUTPUT_DIR = `./docgen-output-${DOCGEN_MODE}`;
const ASTRO_CONTENT_DIR = './src/content/docs';
const SIDEBAR_CONFIG_PATH = './src/data/sidebar.json';

// The ecosystem path — defaults to parent directory (genohype-eco)
const GROVE_ECOSYSTEM_PATH = process.env.GROVE_ECOSYSTEM_PATH || path.resolve(process.cwd(), '..');

async function main() {
  console.log(`Ecosystem path: ${GROVE_ECOSYSTEM_PATH}`);
  console.log(`Docgen mode: ${DOCGEN_MODE}`);

  const manifestPath = path.join(DOCGEN_OUTPUT_DIR, 'manifest.json');
  const hasExistingContent = await fs.pathExists(manifestPath);

  if (!hasExistingContent) {
    console.log('Running docgen aggregate...');
    try {
      const absoluteOutputDir = path.resolve(process.cwd(), DOCGEN_OUTPUT_DIR);

      // Run docgen aggregate from the ecosystem root so it discovers all packages
      execSync(`docgen aggregate --output-dir="${absoluteOutputDir}" --transform astro --mode ${DOCGEN_MODE}`, {
        stdio: 'inherit',
        cwd: GROVE_ECOSYSTEM_PATH,
        env: { ...process.env, DOCGEN_MODE }
      });
    } catch (error) {
      console.error('Failed to run docgen aggregate. Make sure docgen is installed.');
      console.error('Continuing without generated content...');
      return;
    }
  } else {
    console.log('Using existing docgen output...');
  }

  if (!await fs.pathExists(manifestPath)) {
    console.log('No manifest.json found. Keeping existing content...');
    return;
  }

  const manifest = await fs.readJson(manifestPath);

  console.log('Preparing content for Astro...');

  // Empty content directory but preserve index.md as a fallback
  const indexContent = await fs.pathExists(path.join(ASTRO_CONTENT_DIR, 'index.md'))
    ? await fs.readFile(path.join(ASTRO_CONTENT_DIR, 'index.md'), 'utf-8')
    : null;
  await fs.emptyDir(ASTRO_CONTENT_DIR);

  // Copy package documentation
  for (const pkg of manifest.packages) {
    const srcDir = path.join(DOCGEN_OUTPUT_DIR, pkg.name);
    const destDir = path.join(ASTRO_CONTENT_DIR, pkg.name);

    if (!await fs.pathExists(srcDir)) {
      console.warn(`Warning: Source not found for package '${pkg.name}': ${srcDir}`);
      continue;
    }

    await fs.copy(srcDir, destDir);

    // Copy assets (images, videos, asciicasts) to public directory for static serving
    const publicAssetsDir = `./public/docs/${pkg.name}`;
    for (const assetDir of ['images', 'videos', 'asciicasts']) {
      const assetSrc = path.join(srcDir, assetDir);
      if (await fs.pathExists(assetSrc)) {
        await fs.copy(assetSrc, path.join(publicAssetsDir, assetDir));
      }
    }

    // Ensure all markdown files have frontmatter (docgen may produce files without it)
    await ensureFrontmatter(destDir, pkg);

    // Count concepts
    const conceptsDir = path.join(destDir, 'concepts');
    const conceptCount = await countConcepts(conceptsDir);
    console.log(`  Copied docs for ${pkg.name} (${pkg.sections?.length || 0} sections, ${conceptCount} concept docs)`);
  }

  // Create a welcome index page from the first package's overview, or use fallback
  const firstPkg = manifest.packages.find(p => p.sections?.length > 0);
  if (firstPkg) {
    const welcomeContent = `---
title: "Genohype Ecosystem"
description: "Documentation for the genohype genomic data toolkit ecosystem."
template: splash
hero:
  tagline: Fast, memory-efficient tools for genomic data processing.
  actions:
    - text: Get Started
      link: /${firstPkg.name}/01-overview/
      icon: right-arrow
---
`;
    await fs.writeFile(path.join(ASTRO_CONTENT_DIR, 'index.mdx'), welcomeContent);
  } else if (indexContent) {
    await fs.writeFile(path.join(ASTRO_CONTENT_DIR, 'index.md'), indexContent);
  }

  // Generate sidebar config
  const sidebar = generateSidebar(manifest);
  await fs.ensureDir(path.dirname(SIDEBAR_CONFIG_PATH));
  await fs.writeJson(SIDEBAR_CONFIG_PATH, sidebar, { spaces: 2 });
  console.log(`  Wrote sidebar config to ${SIDEBAR_CONFIG_PATH}`);

  console.log('Content preparation complete.');
}

/**
 * Ensure all .md files in a directory have YAML frontmatter.
 * Docgen may produce placeholder files without frontmatter when sections
 * haven't been generated yet. Starlight requires a title in frontmatter.
 */
async function ensureFrontmatter(dir, pkg) {
  const files = await fs.readdir(dir).catch(() => []);
  for (const file of files) {
    if (!file.endsWith('.md')) continue;
    const filePath = path.join(dir, file);
    const content = await fs.readFile(filePath, 'utf-8');

    if (content.trimStart().startsWith('---')) continue; // Already has frontmatter

    // Extract title from first heading or filename
    const headingMatch = content.match(/^#\s+(.+)/m);
    const title = headingMatch ? headingMatch[1] : file.replace(/^\d+-/, '').replace(/\.md$/, '');

    const frontmatter = `---
title: "${title}"
description: "${pkg.description || ''}"
package: "${pkg.name}"
---

`;
    await fs.writeFile(filePath, frontmatter + content);
  }
}

function generateSidebar(manifest) {
  // If manifest has sidebar config, use it to order things
  const sidebar = [];

  // Group packages by category
  const categories = {};
  for (const pkg of manifest.packages) {
    const cat = pkg.category || 'Other';
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(pkg);
  }

  // Use manifest sidebar category_order if available, otherwise default order
  const defaultOrder = ['Genomic Data', 'API', 'Tools'];
  const categoryOrder = manifest.sidebar?.category_order ||
    Object.keys(categories).sort((a, b) => {
      const ia = defaultOrder.indexOf(a);
      const ib = defaultOrder.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });

  for (const catName of categoryOrder) {
    const pkgs = categories[catName];
    if (!pkgs || pkgs.length === 0) continue;

    // If only one package in category, flatten it
    if (pkgs.length === 1) {
      const pkg = pkgs[0];
      sidebar.push(buildPackageGroup(pkg));
    } else {
      // Multiple packages in category — create category group
      sidebar.push({
        label: catName,
        items: pkgs.map(pkg => buildPackageGroup(pkg))
      });
    }
  }

  // Add any uncategorized packages
  for (const catName of Object.keys(categories)) {
    if (!categoryOrder.includes(catName)) {
      for (const pkg of categories[catName]) {
        sidebar.push(buildPackageGroup(pkg));
      }
    }
  }

  return sidebar;
}

function buildPackageGroup(pkg) {
  const items = [];

  if (pkg.sections) {
    for (const section of pkg.sections) {
      // Extract slug from path: ./genohype/01-overview.md -> genohype/01-overview
      const slug = section.path
        .replace(/^\.\//, '')
        .replace(/\.md$/, '');

      // Only include if the file actually exists in the content directory
      const filePath = path.join(ASTRO_CONTENT_DIR, slug + '.md');
      if (!fs.pathExistsSync(filePath)) continue;

      items.push({
        slug
      });
    }
  }

  // Scan for concept directories and add as collapsed groups
  const conceptsDir = path.join(ASTRO_CONTENT_DIR, pkg.name, 'concepts');
  if (fs.pathExistsSync(conceptsDir)) {
    const conceptGroups = [];
    const conceptDirs = fs.readdirSync(conceptsDir).filter(d =>
      fs.statSync(path.join(conceptsDir, d)).isDirectory()
    ).sort();

    for (const conceptId of conceptDirs) {
      const conceptPath = path.join(conceptsDir, conceptId);
      const mdFiles = fs.readdirSync(conceptPath)
        .filter(f => f.endsWith('.md'))
        .sort((a, b) => {
          // overview first, history last, rest alphabetical
          const rank = f => f === 'overview.md' ? -1 : f === 'history.md' ? 1 : 0;
          return rank(a) - rank(b) || a.localeCompare(b);
        });

      if (mdFiles.length === 0) continue;

      // Read concept_title from first file's frontmatter
      const firstFile = fs.readFileSync(path.join(conceptPath, mdFiles[0]), 'utf-8');
      const titleMatch = firstFile.match(/concept_title:\s*"(.+?)"/);
      const conceptTitle = titleMatch ? titleMatch[1] : conceptId.replace(/-/g, ' ');

      conceptGroups.push({
        label: conceptTitle,
        collapsed: true,
        items: mdFiles.map(f => ({
          slug: `${pkg.name}/concepts/${conceptId}/${f.replace(/\.md$/, '')}`
        }))
      });
    }

    if (conceptGroups.length > 0) {
      items.push({
        label: 'Concepts',
        collapsed: true,
        items: conceptGroups
      });
    }
  }

  const label = pkg.title || pkg.name;

  return {
    label,
    items
  };
}

async function countConcepts(conceptsDir) {
  if (!await fs.pathExists(conceptsDir)) return 0;
  let count = 0;
  const dirs = await fs.readdir(conceptsDir);
  for (const d of dirs) {
    const full = path.join(conceptsDir, d);
    if ((await fs.stat(full)).isDirectory()) {
      const files = (await fs.readdir(full)).filter(f => f.endsWith('.md'));
      count += files.length;
    }
  }
  return count;
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
