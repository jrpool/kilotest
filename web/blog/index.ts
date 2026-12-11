/*
  index.ts
  Serves the blog index page and individual blog posts. A post is a complete HTML document at posts/<slug>/index.html, using the same shared placeholders (__head__, __header__, __footer__) as every other page, so posts automatically have the site styling. Adding a post means: (1) creating posts/<slug>/index.html with the article metadata in its head (og:type=article, og:title, og:description, og:url of https://kilotest.com/blog.html/<slug>, article:published_time, and article:author) and an article element whose header contains the h1 and a byline naming the author in a link with rel="author", followed by the date in a time element with a datetime attribute; (2) linking it from the index template; (3) adding it to sitemap.xml; and (4) adding it to the Blog section of llms.txt and the blog entry to llms-full.txt.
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
  // The slug pattern excludes path separators and parent references, so the tail cannot address a file outside the posts directory.
  if (/^[a-z0-9][a-z0-9-]*$/.test(pathTail)) {
    // A missing or unreadable file is a nonexistent post, reported below.
    const answerPage = await populateFile(
      path.join(import.meta.dirname, 'posts', pathTail, 'index.html'), {}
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
