import MappingWorkspace from '@/components/MappingWorkspace';
import FacultyByline from '@/components/FacultyByline';
import { safeJsonLd } from '@/lib/jsonLd';
import { buildAuthorPersonRef } from '@/lib/authorEntity';

export const revalidate = 86400;

export const metadata = {
  title: 'Interactive UPSC Geography Atlas & Places in News (PIN)',
  alternates: {
    canonical: 'https://www.upscgpt.in/atlas',
  },
};

export default function AtlasMappingPage() {
  const atlasJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'Interactive Geography Atlas & Places in News | UPSCGPT',
    description:
      'UPSC CSE & CDS Spatial Intelligence Engine: Static Mapping (India & World), Daily Places in News (PIN), and IR Mapping.',
    url: 'https://www.upscgpt.in/atlas',
    author: buildAuthorPersonRef(),
    reviewedBy: buildAuthorPersonRef(),
    isPartOf: {
      '@type': 'WebSite',
      name: 'UPSCGPT',
      url: 'https://www.upscgpt.in',
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(atlasJsonLd) }}
      />
      <MappingWorkspace initialMode={null} />
      <div style={{ maxWidth: '1200px', margin: '0 auto 24px', padding: '0 20px' }}>
        <FacultyByline />
      </div>
    </>
  );
}
