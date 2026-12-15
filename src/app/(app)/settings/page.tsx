import { Settings2 } from 'lucide-react';
import { FeatureComingSoon } from '@/components/layout/feature-coming-soon';
export default function SettingsPage() {
  return <FeatureComingSoon icon={Settings2} eyebrow="PARAMÈTRES" title="Les réglages arrivent par étapes." description="Les paramètres de sécurité, de marque et de fournisseur d’envoi seront activés au fil des phases. L’accès administrateur est protégé par adresse e-mail et mot de passe." />;
}
