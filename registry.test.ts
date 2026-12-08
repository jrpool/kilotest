/*
  registry.test.ts
  Tests for registry.ts.
*/

// IMPORTS

import {mock, test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  changeRegistry,
  exemplarSiteName,
  getExemplarPageIDs,
  getHost,
  getMatchingSiteIDs,
  getNameKey,
  getNewID,
  getRegistry,
  getSitePages,
  isPageError,
  isPageID,
  isSiteID,
  normalizeName,
  planPage,
  registerPage,
  registryPath,
  reviseRegistrations
} from './registry.ts';
import type {PageError, PageRecord, RegisteredPage} from './registry.ts';

// FUNCTIONS

// Runs an asynchronous function with DB_DIR pointing to a new temporary data directory, and then removes the directory.
const withDB = async (run: (dbDir: string) => Promise<void>): Promise<void> => {
  const savedDBDir = process.env.DB_DIR;
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilotest-registry-'));
  try {
    process.env.DB_DIR = dbDir;
    await run(dbDir);
  }
  finally {
    if (savedDBDir === undefined) {
      delete process.env.DB_DIR;
    }
    else {
      process.env.DB_DIR = savedDBDir;
    }
    fs.rmSync(dbDir, {recursive: true, force: true});
  }
};

// TESTS

test('isSiteID and isPageID accept only identifiers of their own type', () => {
  assert.equal(isSiteID('s-2fw2ea'), true);
  assert.equal(isSiteID('p-l6vni7ua'), false);
  assert.equal(isSiteID('s-2FW2EA'), false);
  assert.equal(isSiteID(7), false);
  assert.equal(isPageID('p-l6vni7ua'), true);
  assert.equal(isPageID('p-l6vni7u'), false);
  assert.equal(isPageID('s-2fw2ea'), false);
});
test('getNewID regenerates an identifier that is already used', () => {
  // Make the first identifier all zeros and the second all ones.
  let callCount = 0;
  const random = mock.method(Math, 'random', () => callCount++ < 6 ? 0 : 1 / 36);
  try {
    const usedIDs = new Set(['s-000000']);
    assert.equal(getNewID('site', usedIDs), 's-111111');
    assert.equal(usedIDs.has('s-111111'), true);
  }
  finally {
    random.mock.restore();
  }
  assert.match(getNewID('page', new Set()), /^p-[0-9a-z]{8}$/);
});
test('getRegistry returns an empty registry if none exists and throws if one is defective', async () => {
  await withDB(async () => {
    assert.deepEqual(await getRegistry(), {sites: {}, pages: {}});
    fs.writeFileSync(registryPath(), '{');
    await assert.rejects(getRegistry(), /Registry not JSON/);
    fs.rmSync(registryPath());
    fs.mkdirSync(registryPath());
    await assert.rejects(getRegistry(), /Registry unreadable/);
  });
});
test('changeRegistry writes only when the change says so', async () => {
  await withDB(async dbDir => {
    const result = await changeRegistry(registry => {
      registry.sites['s-aaaaaa'] = 'A';
      return {write: false, result: 'unchanged'};
    });
    assert.equal(result, 'unchanged');
    assert.equal(fs.existsSync(registryPath()), false);
    await changeRegistry(registry => {
      registry.sites['s-aaaaaa'] = 'A';
      return {write: true, result: null};
    });
    assert.deepEqual(await getRegistry(), {sites: {'s-aaaaaa': 'A'}, pages: {}});
    // No temporary file remains.
    assert.deepEqual(fs.readdirSync(dbDir), ['registry.json']);
  });
});
test('getNameKey ignores case, apostrophes, white space, and punctuation, but not parenthesized parts', () => {
  assert.equal(getNameKey('Women’s  Liberation Front'), getNameKey('womens liberation front.'));
  assert.notEqual(getNameKey('Springfield (Oregon)'), getNameKey('Springfield (Illinois)'));
});
test('getHost returns the lowercase host of a URL, or an empty string for an invalid URL', () => {
  assert.equal(getHost('https://WWW.Example.org/a'), 'www.example.org');
  assert.equal(getHost('not a URL'), '');
});
test('planPage resolves targets and reports why a target cannot be resolved', () => {
  const registry = {
    sites: {'s-aaaaaa': 'Example Org'},
    pages: {'p-aaaaaaaa': {sites: ['s-aaaaaa'], name: 'Home', url: 'https://example.org/'}}
  };
  assert.deepEqual(planPage(registry, {pageID: 'p-aaaaaaaa'}), {
    siteID: 's-aaaaaa', siteName: 'Example Org', pageID: 'p-aaaaaaaa', pageName: 'Home', url: 'https://example.org/'
  });
  assert.deepEqual(planPage(registry, {pageID: 'p-zzzzzzzz'}), {result: 'noPage'});
  assert.deepEqual(
    planPage(registry, {siteID: 's-aaaaaa', pageName: 'contact', url: 'https://example.org/contact'}),
    {siteID: 's-aaaaaa', siteName: 'Example Org', pageID: null, pageName: 'contact', url: 'https://example.org/contact'}
  );
  assert.deepEqual(
    planPage(registry, {siteID: 's-zzzzzz', pageName: 'contact', url: 'https://example.org/contact'}), {result: 'noSite'}
  );
  // Page names match after normalization.
  assert.deepEqual(
    planPage(registry, {siteID: 's-aaaaaa', pageName: ' home ', url: 'https://example.org/x'}),
    {result: 'pageExists', pageID: 'p-aaaaaaaa'}
  );
  assert.deepEqual(
    planPage(registry, {siteName: 'example org.', pageName: 'home', url: 'https://example.org/'}),
    {result: 'siteExists', siteID: 's-aaaaaa'}
  );
  assert.deepEqual(
    planPage(registry, {siteName: 'Example Org (EO)', pageName: 'home', url: 'https://eo.org/'}),
    {siteID: null, siteName: 'Example Org (EO)', pageID: null, pageName: 'home', url: 'https://eo.org/'}
  );
});
test('registerPage creates sites and pages, returns existing pages, and refuses unresolvable targets', async () => {
  await withDB(async () => {
    const first = await registerPage({siteName: 'Example', pageName: 'home', url: 'https://example.org/'});
    assert.equal(isPageError(first), false);
    const {siteID, pageID} = first as RegisteredPage;
    assert.equal(isSiteID(siteID) && isPageID(pageID), true);
    const second = await registerPage({siteID, pageName: 'contact', url: 'https://example.org/contact'});
    assert.equal((second as RegisteredPage).siteID, siteID);
    // An existing page is returned without a change.
    assert.deepEqual(await registerPage({pageID}), first);
    assert.deepEqual(await registerPage({siteName: 'EXAMPLE', pageName: 'x', url: 'https://x.org/'}), {
      result: 'siteExists', siteID
    } satisfies PageError);
    const registry = await getRegistry();
    assert.deepEqual(registry.sites, {[siteID]: 'Example'});
    assert.deepEqual(registry.pages[pageID], {sites: [siteID], name: 'home', url: 'https://example.org/'});
    assert.deepEqual(getSitePages(registry, siteID).map(([, page]) => page.name), ['contact', 'home']);
    assert.deepEqual(getSitePages(registry, 's-zzzzzz'), []);
  });
});
test('getExemplarPageIDs returns the identifiers of the pages of the exemplar site only', async () => {
  await withDB(async () => {
    const first = await registerPage({
      siteName: exemplarSiteName, pageName: 'iframes', url: 'https://kilotest.com/exemplars/iframes.html'
    }) as RegisteredPage;
    const second = await registerPage({
      siteID: first.siteID, pageName: 'other', url: 'https://kilotest.com/exemplars/other.html'
    }) as RegisteredPage;
    await registerPage({siteName: 'Other Site', pageName: 'home', url: 'https://example.org/'});
    const registry = await getRegistry();
    assert.deepEqual(getExemplarPageIDs(registry), new Set([first.pageID, second.pageID]));
  });
});
test('getExemplarPageIDs returns an empty set if the exemplar site does not exist', async () => {
  await withDB(async () => {
    await registerPage({siteName: 'Other Site', pageName: 'home', url: 'https://example.org/'});
    assert.deepEqual(getExemplarPageIDs(await getRegistry()), new Set());
    assert.deepEqual(getExemplarPageIDs({sites: {}, pages: {}}), new Set());
  });
});
test('getMatchingSiteIDs matches sites by name, ignoring case, white space, and punctuation, and by the domains of their pages', () => {
  const registry = {
    sites: {'s-aaaaaa': 'Pacific Northwest Software Quality Conference', 's-bbbbbb': 'Example Org', 's-cccccc': 'Other'},
    pages: {
      'p-aaaaaaaa': {sites: ['s-aaaaaa'], name: 'home', url: 'https://pnsqc.org/'},
      'p-bbbbbbbb': {sites: ['s-bbbbbb'], name: 'shop', url: 'https://shop.example.co.uk/cart'},
      'p-cccccccc': {sites: ['s-cccccc'], name: 'home', url: 'not a URL'}
    }
  };
  assert.deepEqual(getMatchingSiteIDs(registry, 'software quality'), new Set(['s-aaaaaa']));
  assert.deepEqual(getMatchingSiteIDs(registry, 'EXAMPLE-ORG'), new Set(['s-bbbbbb']));
  assert.deepEqual(getMatchingSiteIDs(registry, 'pnsqc.org'), new Set(['s-aaaaaa']));
  assert.deepEqual(getMatchingSiteIDs(registry, 'https://www.pnsqc.org/about'), new Set(['s-aaaaaa']));
  assert.deepEqual(getMatchingSiteIDs(registry, 'www.example.co.uk'), new Set(['s-bbbbbb']));
  assert.deepEqual(getMatchingSiteIDs(registry, 'nowhere.net'), new Set());
  assert.deepEqual(getMatchingSiteIDs(registry, '...'), new Set());
});
test('changeRegistry serializes concurrent changes', async () => {
  await withDB(async () => {
    const first = await registerPage({siteName: 'Example', pageName: 'home', url: 'https://example.org/'});
    const {siteID} = first as RegisteredPage;
    await Promise.all(['a', 'b', 'c', 'd'].map(
      pageName => registerPage({siteID, pageName, url: `https://example.org/${pageName}`})
    ));
    const registry = await getRegistry();
    assert.equal(Object.keys(registry.sites).length, 1);
    assert.equal(Object.keys(registry.pages).length, 5);
  });
});

test('reviseRegistrations changes names and URLs in the registry, all or none, and refuses conflicting revisions', async () => {
  await withDB(async () => {
    const firstURL = 'https://first.example.com/';
    const aboutURL = 'https://first.example.com/about';
    const secondURL = 'https://second.example.com/';
    const first = await registerPage({siteName: 'First Site', pageName: 'home', url: firstURL}) as RegisteredPage;
    const about = await registerPage({siteID: first.siteID, pageName: 'about', url: aboutURL}) as RegisteredPage;
    const second = await registerPage({siteName: 'Second Site', pageName: 'home', url: secondURL}) as RegisteredPage;
    // Unchanged values are not changes, and nothing is written.
    assert.deepEqual(
      await reviseRegistrations(first.siteID, 'First Site', null, {[first.pageID]: {name: 'home', url: firstURL}}),
      {result: 'ok', changeCount: 0}
    );
    // A site name, a page name, and a URL can be revised together, and a null site name leaves the site name unchanged.
    assert.deepEqual(
      await reviseRegistrations(
        first.siteID, 'Site One', null, {[about.pageID]: {name: 'about us', url: `${aboutURL}-us`}}
      ),
      {result: 'ok', changeCount: 3}
    );
    assert.deepEqual(await reviseRegistrations(first.siteID, null, null, {}), {result: 'ok', changeCount: 0});
    // A site may keep its own name key, but not take that of another site.
    assert.deepEqual(await reviseRegistrations(first.siteID, 'site-one', null, {}), {result: 'ok', changeCount: 1});
    assert.deepEqual(
      await reviseRegistrations(first.siteID, 'SECOND site', null, {}), {result: 'siteExists', siteID: second.siteID}
    );
    // Two pages of a site may exchange names and URLs, but not share a name.
    assert.deepEqual(
      await reviseRegistrations(first.siteID, null, null, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`}, [about.pageID]: {name: 'home', url: firstURL}
      }),
      {result: 'ok', changeCount: 4}
    );
    const shared = await reviseRegistrations(
      first.siteID, 'Refused Name', null, {[about.pageID]: {name: 'About  US', url: firstURL}}
    );
    assert.equal(shared.result, 'pageExists');
    assert.equal('name' in shared && normalizeName(shared.name), 'about us');
    // A page may take a URL equivalent to its own, but not one equivalent to that of another page of any site.
    assert.deepEqual(
      await reviseRegistrations(
        first.siteID, null, null, {[about.pageID]: {name: 'home', url: 'https://www.first.example.com'}}
      ),
      {result: 'ok', changeCount: 1}
    );
    assert.deepEqual(
      await reviseRegistrations(
        first.siteID, null, null, {[about.pageID]: {name: 'home', url: 'https://WWW.second.example.com'}}
      ),
      {result: 'urlExists', pageID: about.pageID, otherPageID: second.pageID}
    );
    // A nonexistent site, a nonexistent page, and a page of another site are refused.
    assert.deepEqual(await reviseRegistrations('s-absent', 'Name', null, {}), {result: 'noSite'});
    assert.deepEqual(
      await reviseRegistrations(first.siteID, null, null, {'p-absent00': {name: 'x', url: firstURL}}),
      {result: 'noPage', pageID: 'p-absent00'}
    );
    assert.deepEqual(
      await reviseRegistrations(first.siteID, null, null, {[second.pageID]: {name: 'x', url: secondURL}}),
      {result: 'noPage', pageID: second.pageID}
    );
    // A page can be moved to the named site, matched by name key.
    assert.deepEqual(
      await reviseRegistrations(first.siteID, null, {name: 'SECOND site', isNew: false}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true}
      }),
      {result: 'ok', changeCount: 1}
    );
    assert.deepEqual((await getRegistry()).pages[first.pageID]?.sites, [second.siteID]);
    // Moving a page to a site it already belongs to is not a change.
    assert.deepEqual(
      await reviseRegistrations(second.siteID, null, {name: 'Second Site', isNew: false}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true}
      }),
      {result: 'ok', changeCount: 0}
    );
    // A move is refused if the site to move to is the name of no site or is not named at all.
    assert.deepEqual(
      await reviseRegistrations(second.siteID, null, {name: 'No Such Site', isNew: false}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true}
      }),
      {result: 'noSiteNamed', name: 'No Such Site'}
    );
    assert.deepEqual(
      await reviseRegistrations(second.siteID, null, null, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true}
      }),
      {result: 'noSiteNamed', name: ''}
    );
    // A site to move pages to, whether existent or to be created, is refused if no page is to be moved, and no site is created.
    assert.deepEqual(
      await reviseRegistrations(second.siteID, null, {name: 'Site One', isNew: false}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`}
      }),
      {result: 'noMove'}
    );
    assert.deepEqual(
      await reviseRegistrations(second.siteID, null, {name: 'Fourth Site', isNew: true}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`}
      }),
      {result: 'noMove'}
    );
    assert.equal(Object.keys((await getRegistry()).sites).length, 2);
    // A move is refused if it would give two pages of the new site the same name.
    assert.deepEqual(
      await reviseRegistrations(first.siteID, null, {name: 'Second Site', isNew: false}, {
        [about.pageID]: {name: 'home', url: 'https://www.first.example.com', move: true}
      }),
      {result: 'pageExists', name: 'home'}
    );
    // A moved page can be moved back, together with a revision of the name of the site it is moved from.
    assert.deepEqual(
      await reviseRegistrations(second.siteID, '2nd Site', {name: 'Site One', isNew: false}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true}
      }),
      {result: 'ok', changeCount: 2}
    );
    assert.deepEqual((await getRegistry()).pages[first.pageID]?.sites, [first.siteID]);
    assert.equal((await getRegistry()).sites[second.siteID], '2nd Site');
    // If a page belongs to several sites, moving it from one replaces only that membership.
    await changeRegistry(registry => {
      (registry.pages[about.pageID] as PageRecord).sites.push(second.siteID);
      return {write: true, result: null};
    });
    assert.deepEqual(
      await reviseRegistrations(second.siteID, null, {name: 'Site One', isNew: false}, {
        [about.pageID]: {name: 'home', url: 'https://www.first.example.com', move: true}
      }),
      {result: 'ok', changeCount: 1}
    );
    assert.deepEqual((await getRegistry()).pages[about.pageID]?.sites, [first.siteID]);
    // Pages can be moved to a site created by the revision.
    assert.deepEqual(
      await reviseRegistrations(first.siteID, null, {name: 'Third Site', isNew: true}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true},
        [about.pageID]: {name: 'home', url: 'https://www.first.example.com', move: true}
      }),
      {result: 'ok', changeCount: 2}
    );
    const splitRegistry = await getRegistry();
    const thirdSiteID = Object.keys(splitRegistry.sites)
    .find(id => ![first.siteID, second.siteID].includes(id)) as string;
    assert.equal(splitRegistry.sites[thirdSiteID], 'Third Site');
    assert.deepEqual(splitRegistry.pages[first.pageID]?.sites, [thirdSiteID]);
    assert.deepEqual(splitRegistry.pages[about.pageID]?.sites, [thirdSiteID]);
    // A site to be created whose name is already that of a site is refused.
    assert.deepEqual(
      await reviseRegistrations(thirdSiteID, null, {name: '2nd Site', isNew: true}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true}
      }),
      {result: 'newSiteExists', siteID: second.siteID}
    );
    // The pages can be moved back to their former site by its name.
    assert.deepEqual(
      await reviseRegistrations(thirdSiteID, null, {name: 'Site One', isNew: false}, {
        [first.pageID]: {name: 'about us', url: `${aboutURL}-us`, move: true},
        [about.pageID]: {name: 'home', url: 'https://www.first.example.com', move: true}
      }),
      {result: 'ok', changeCount: 2}
    );
    // Refused revisions change nothing.
    const registry = await getRegistry();
    assert.equal(registry.sites[first.siteID], 'site-one');
    assert.deepEqual(registry.pages[first.pageID], {sites: [first.siteID], name: 'about us', url: `${aboutURL}-us`});
    assert.deepEqual(registry.pages[about.pageID], {sites: [first.siteID], name: 'home', url: 'https://www.first.example.com'});
    assert.deepEqual(registry.pages[second.pageID], {sites: [second.siteID], name: 'home', url: secondURL});
  });
});
