import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { ImportWizard } from '@/components/import/import-wizard';

export default function ImportPage() {
  return (
    <div className="page-wrap import-page animate-fade-in">
      <div className="page-heading import-heading">
        <div className="import-heading-copy">
          <div className="eyebrow text-teal">
            <span className="eyebrow-dot" /> IMPORT DE CONTACTS
          </div>
          <h1>Importer votre fichier</h1>
          <p>CSV ou Excel, jusqu’à 50 Mo. Vos lignes sont contrôlées avant d’être ajoutées.</p>
        </div>
        <Link href="/contacts" className="import-back-button">
          <ArrowLeft size={16} /> Retour aux contacts
        </Link>
      </div>
      <ImportWizard />
    </div>
  );
}
