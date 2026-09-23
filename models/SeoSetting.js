const mongoose = require('mongoose');

const seoSettingSchema = new mongoose.Schema(
  {
    pageId: {
      type: String,
      required: true,
      unique: true,
      default: 'home',
    },
    title: {
      type: String,
      default: 'BOVATO MEN — High-Performance Men\'s Grooming & Skin Care',
    },
    subtitle: {
      type: String,
      default: 'Dermatologist tested, toxin-free skincare routines engineered specifically for men.',
    },
    content: {
      type: String,
      default: '',
    },
    // Cover / OpenGraph Image
    coverImage: {
      type: String,
      default: '',
    },
    imageAltText: {
      type: String,
      default: 'BOVATO Skincare & Grooming',
    },
    caption: {
      type: String,
      default: '',
    },
    // Author / Organization info
    authorPhoto: {
      type: String,
      default: '',
    },
    authorName: {
      type: String,
      default: 'BOVATO Editorial Team',
    },
    authorRole: {
      type: String,
      default: 'Dermatology & Formulations Lead',
    },
    photoCaption: {
      type: String,
      default: '',
    },
    // Page Details
    slug: {
      type: String,
      default: '/',
    },
    tags: {
      type: [String],
      default: ['mens skincare', 'dermatology', 'face wash', 'sunscreen', 'beard care'],
    },
    readTime: {
      type: String,
      default: '3 min read',
    },
    // Visibility
    visibility: {
      type: String,
      enum: ['Published', 'Draft'],
      default: 'Published',
    },
    // Social Links
    socialLinks: {
      facebook: { type: String, default: 'https://facebook.com/bovato_india' },
      twitter: { type: String, default: 'https://x.com/bovato_india' },
      linkedin: { type: String, default: 'https://linkedin.com/company/bovato' },
      instagram: { type: String, default: 'https://instagram.com/bovato_india' },
      youtube: { type: String, default: 'https://youtube.com/@bovato_india' },
      whatsapp: { type: String, default: 'https://wa.me/919876543210' },
    },
    // Technical SEO
    canonicalUrl: {
      type: String,
      default: 'https://bovato.in/',
    },
    metaKeywords: {
      type: [String],
      default: ['bovato', 'men grooming', 'skincare for men', 'face wash', 'sunscreen spf 50'],
    },
    robotsIndex: {
      type: Boolean,
      default: true,
    },
    customRobotsTxt: {
      type: String,
      default: 'User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /checkout\n\nSitemap: https://bovato.in/sitemap.xml',
    },
    structuredData: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('SeoSetting', seoSettingSchema);
