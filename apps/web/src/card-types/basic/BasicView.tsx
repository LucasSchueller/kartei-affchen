import { useTranslation } from 'react-i18next';
import type { BasicFields } from '@kartei/card-types';
import type { CardTypeView, EditorProps } from '../types';
import { CardText } from '../writing/CardText';
import { EditorOptions, OptionSwitch } from '../writing/EditorOptions';

function BasicEditor({ fields, onChange, issues }: EditorProps<BasicFields>) {
  const { t } = useTranslation();
  return (
    <div className="ka-write-faces">
      {(['front', 'back'] as const).map((name) => (
        <CardText
          key={name}
          label={t(`cardTypes.basic.${name}`)}
          value={fields[name]}
          onValue={(value) => onChange({ ...fields, [name]: value })}
          issues={issues}
          path={name}
          look={name === 'front' ? 'question' : 'answer'}
          testId={`preview-${name}`}
        />
      ))}
      <EditorOptions>
        <OptionSwitch
          label={t('cardTypes.basic.reverse')}
          checked={fields.reverse}
          onChange={(reverse) => onChange({ ...fields, reverse })}
        />
      </EditorOptions>
    </div>
  );
}

export const basicView: CardTypeView<BasicFields> = { Editor: BasicEditor };
