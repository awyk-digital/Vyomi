import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/admin', '/vr', '/vr-walkthrough.html'],
    },
    sitemap: 'https://www.vyomifitness.in/sitemap.xml',
  };
}

