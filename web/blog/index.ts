/*
  index.ts
  Serves the blog index page and individual blog posts. A post is a complete HTML
  document in the posts directory, named <slug>.html, using the same shared
  placeholders (__head__, __header__, __footer__) as every other page, so posts
  automatically have the site styling. Adding a post means adding its file,
  linking it from the index template, and adding it to sitemap.xml.
*/

// IMPORTS

import path from 'node:path';
import {populateFile, populateTemplate} from '../../util.ts';

// FUNCTIONS

// Returns the blog index page or a blog post page.
export const answer = async (pathTail: string) => {
  // If no post is specified, return the blog index page.
  if (!pathTail) {
    return {
      status: 'ok',
      answerPage: await populateTemplate(import.meta.dirname, {})
    };
  }
  // Otherwise, if the tail is a well-formed post slug, try to serve its post.
  // The slug pattern excludes path separators and parent references, so the tail
  // cannot address a file outside the posts directory.
  if (/^[a-z0-9][a-z0-9-]*$/.test(pathTail)) {
    // A missing or unreadable file is a nonexistent post, reported below.
    const answerPage = await populateFile(
      path.join(import.meta.dirname, 'posts', `${pathTail}.html`), {}
    ).catch(() => null);
    if (answerPage !== null) {
      return {
        status: 'ok',
        answerPage
      };
    }
  }
  // The post does not exist or the slug is malformed.
  return {
    status: 'error',
    message: 'No such blog post'
  };
};
