
CREATE TABLE IF NOT EXISTS cms_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}',
  meta_title text,
  meta_description text,
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE cms_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public_read_published_cms" ON cms_pages
  FOR SELECT TO anon, authenticated USING (is_published = true);

CREATE POLICY "admin_select_cms" ON cms_pages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

CREATE POLICY "admin_insert_cms" ON cms_pages FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

CREATE POLICY "admin_update_cms" ON cms_pages FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true))
  WITH CHECK (EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

CREATE POLICY "admin_delete_cms" ON cms_pages FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM users_profile WHERE id = auth.uid() AND is_admin = true));

CREATE OR REPLACE FUNCTION update_cms_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

DROP TRIGGER IF EXISTS cms_pages_updated_at ON cms_pages;
CREATE TRIGGER cms_pages_updated_at
  BEFORE UPDATE ON cms_pages
  FOR EACH ROW EXECUTE FUNCTION update_cms_updated_at();

INSERT INTO cms_pages (slug, title, content, meta_title, meta_description) VALUES
  ('home',     'Home',             '{"hero_title":"AI-Powered Social Media Content","hero_subtitle":"Create platform-optimised posts, captions, hashtags, and images in seconds.","hero_cta":"Start Free","features_title":"Everything you need to grow","features_subtitle":"Powerful tools built for modern social media teams"}', 'SocioVik — AI Social Media Content Generator', 'Generate AI-powered social media content for Instagram, Twitter, LinkedIn and more.'),
  ('about',    'About Us',         '{"heading":"About SocioVik","body":"SocioVik is an AI-powered social media content platform designed to help creators, brands, and agencies produce high-quality content at scale."}', 'About SocioVik', 'Learn about SocioVik and our mission to simplify social media content creation.'),
  ('features', 'Features',         '{"heading":"Powerful AI Features","subheading":"Everything you need to create, schedule, and publish social media content."}', 'SocioVik Features', 'Explore SocioVik features.'),
  ('pricing',  'Pricing',          '{"heading":"Simple, Transparent Pricing","subheading":"Choose a plan that works for your team."}', 'SocioVik Pricing', 'View SocioVik pricing plans.'),
  ('faq',      'FAQ',              '{"heading":"Frequently Asked Questions","items":[{"q":"What is SocioVik?","a":"SocioVik is an AI-powered social media content generator."},{"q":"How does token pricing work?","a":"Each text generation costs 50 tokens and each image costs 100 tokens. Tokens reset monthly."}]}', 'SocioVik FAQ', 'Frequently asked questions about SocioVik.'),
  ('blog',     'Blog',             '{"heading":"SocioVik Blog","subheading":"Tips, insights, and updates from the SocioVik team."}', 'SocioVik Blog', 'Read the latest from SocioVik.'),
  ('careers',  'Careers',          '{"heading":"Work With Us","subheading":"Join our team and help build the future of AI content creation.","positions":[]}', 'Careers at SocioVik', 'Explore open positions at SocioVik.'),
  ('contact',  'Contact',          '{"heading":"Get in Touch","email":"support@sociovik.com","subheading":"We would love to hear from you."}', 'Contact SocioVik', 'Contact SocioVik support.'),
  ('privacy',  'Privacy Policy',   '{"heading":"Privacy Policy","last_updated":"2025-01-01","body":"Your privacy is important to us."}', 'Privacy Policy — SocioVik', 'SocioVik Privacy Policy.'),
  ('terms',    'Terms of Service', '{"heading":"Terms of Service","last_updated":"2025-01-01","body":"By using SocioVik, you agree to these terms of service."}', 'Terms of Service — SocioVik', 'SocioVik Terms of Service.'),
  ('refund',   'Refund Policy',    '{"heading":"Refund Policy","body":"We offer a 7-day money-back guarantee on all paid plans."}', 'Refund Policy — SocioVik', 'SocioVik Refund Policy.'),
  ('shipping', 'Shipping Policy',  '{"heading":"Shipping Policy","body":"SocioVik is a digital software product. No physical shipping applies."}', 'Shipping Policy — SocioVik', 'SocioVik Shipping Policy.')
ON CONFLICT (slug) DO NOTHING;
