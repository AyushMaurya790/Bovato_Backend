const express = require('express');
const asyncHandler = require('express-async-handler');
const SeoSetting = require('../models/SeoSetting');
const Product = require('../models/Product');
const { protect, admin } = require('../middleware/authMiddleware');

const router = express.Router();

// Default SEO configuration fallback
const DEFAULT_SEO = {
  pageId: 'home',
  title: 'BOVATO MEN — High-Performance Men\'s Grooming & Skin Care',
  subtitle: 'Dermatologist tested, toxin-free skincare routines engineered specifically for men.',
  content: 'BOVATO is India\'s premium high-performance men\'s grooming brand. Formulated with dermatologist-backed clean actives including Korean Ginseng, Niacinamide, Alpha Arbutin, Ceramide Complex and New-Gen UV Filters.',
  coverImage: 'https://bovato.in/images/og-home.jpg',
  imageAltText: 'BOVATO Skincare & Grooming Products',
  caption: 'Signature BOVATO Marine & Sunready Grooming Collection',
  authorPhoto: '',
  authorName: 'BOVATO Editorial Team',
  authorRole: 'Dermatology & Formulations Lead',
  photoCaption: 'Certified Cosmetic Dermatologist Panel',
  slug: '/',
  tags: ['mens skincare', 'dermatology', 'face wash', 'sunscreen', 'beard care'],
  readTime: '3 min read',
  visibility: 'Published',
  socialLinks: {
    facebook: 'https://facebook.com/bovato_india',
    twitter: 'https://x.com/bovato_india',
    linkedin: 'https://linkedin.com/company/bovato',
    instagram: 'https://instagram.com/bovato_india',
    youtube: 'https://youtube.com/@bovato_india',
    whatsapp: 'https://wa.me/919876543210',
  },
  canonicalUrl: 'https://bovato.in/',
  metaKeywords: ['bovato', 'men grooming', 'skincare for men', 'face wash', 'sunscreen spf 50', 'beard care'],
  robotsIndex: true,
  customRobotsTxt: 'User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /checkout\n\nSitemap: https://bovato.in/sitemap.xml',
};

// @desc    Get SEO settings for a page (default: home)
// @route   GET /api/seo
// @route   GET /api/seo/:pageId
// @access  Public
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const pageId = req.query.pageId || 'home';
    let setting = await SeoSetting.findOne({ pageId });
    if (!setting) {
      setting = DEFAULT_SEO;
    }
    res.json(setting);
  })
);

router.get(
  '/home',
  asyncHandler(async (req, res) => {
    let setting = await SeoSetting.findOne({ pageId: 'home' });
    if (!setting) {
      setting = DEFAULT_SEO;
    }
    res.json(setting);
  })
);

router.get(
  '/page/:pageId',
  asyncHandler(async (req, res) => {
    const { pageId } = req.params;
    let setting = await SeoSetting.findOne({ pageId });
    if (!setting) {
      setting = { ...DEFAULT_SEO, pageId, slug: `/${pageId}` };
    }
    res.json(setting);
  })
);

// @desc    Update or create SEO settings
// @route   PUT /api/seo
// @route   PUT /api/seo/:pageId
// @access  Private/Admin
router.put(
  '/',
  protect,
  admin,
  asyncHandler(async (req, res) => {
    const pageId = req.body.pageId || 'home';
    const payload = { ...req.body, pageId };

    const setting = await SeoSetting.findOneAndUpdate(
      { pageId },
      payload,
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.json({
      success: true,
      message: `${pageId} SEO configuration successfully saved!`,
      data: setting,
    });
  })
);

router.put(
  '/home',
  protect,
  admin,
  asyncHandler(async (req, res) => {
    const payload = { ...req.body, pageId: 'home' };

    const setting = await SeoSetting.findOneAndUpdate(
      { pageId: 'home' },
      payload,
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.json({
      success: true,
      message: 'Home Page SEO successfully published!',
      data: setting,
    });
  })
);

// @desc    Generate dynamic XML sitemap
// @route   GET /api/seo/sitemap.xml
// @access  Public
router.get(
  '/sitemap.xml',
  asyncHandler(async (req, res) => {
    const baseUrl = process.env.CLIENT_URL || 'https://bovato.in';
    const now = new Date().toISOString().split('T')[0];

    const staticRoutes = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/shop', priority: '0.9', changefreq: 'daily' },
      { path: '/build-kit', priority: '0.8', changefreq: 'weekly' },
      { path: '/quiz', priority: '0.8', changefreq: 'weekly' },
      { path: '/offer', priority: '0.7', changefreq: 'weekly' },
      { path: '/wishlist', priority: '0.5', changefreq: 'monthly' },
      { path: '/auth', priority: '0.4', changefreq: 'monthly' },
    ];

    let productUrls = [];
    try {
      const products = await Product.find({ isActive: true }).select('slug updatedAt');
      productUrls = products.map((p) => ({
        path: `/product/${p.slug}`,
        lastmod: (p.updatedAt ? new Date(p.updatedAt) : new Date()).toISOString().split('T')[0],
        priority: '0.8',
        changefreq: 'weekly',
      }));
    } catch {
      // product fallback
    }

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

    staticRoutes.forEach((route) => {
      xml += `  <url>\n`;
      xml += `    <loc>${baseUrl}${route.path}</loc>\n`;
      xml += `    <lastmod>${now}</lastmod>\n`;
      xml += `    <changefreq>${route.changefreq}</changefreq>\n`;
      xml += `    <priority>${route.priority}</priority>\n`;
      xml += `  </url>\n`;
    });

    productUrls.forEach((route) => {
      xml += `  <url>\n`;
      xml += `    <loc>${baseUrl}${route.path}</loc>\n`;
      xml += `    <lastmod>${route.lastmod}</lastmod>\n`;
      xml += `    <changefreq>${route.changefreq}</changefreq>\n`;
      xml += `    <priority>${route.priority}</priority>\n`;
      xml += `  </url>\n`;
    });

    xml += `</urlset>`;

    res.header('Content-Type', 'application/xml');
    res.send(xml);
  })
);

// @desc    Generate dynamic robots.txt
// @route   GET /api/seo/robots.txt
// @access  Public
router.get(
  '/robots.txt',
  asyncHandler(async (req, res) => {
    let setting = await SeoSetting.findOne({ pageId: 'home' });
    const baseUrl = process.env.CLIENT_URL || 'https://bovato.in';

    let robotsContent = '';
    if (setting && setting.visibility === 'Draft') {
      robotsContent = `User-agent: *\nDisallow: /\n`;
    } else if (setting && setting.customRobotsTxt) {
      robotsContent = setting.customRobotsTxt;
    } else {
      robotsContent = `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /checkout\n\nSitemap: ${baseUrl}/sitemap.xml\n`;
    }

    res.header('Content-Type', 'text/plain');
    res.send(robotsContent);
  })
);

module.exports = router;
