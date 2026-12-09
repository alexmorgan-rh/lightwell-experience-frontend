import { useMemo, useState } from 'react';
import { useRemoteHook } from '@scalprum/react-core';
import { useFlag } from '@unleash/proxy-client-react';
import { CardBody, Content, PageSection, Switch } from '@patternfly/react-core';
import {
  LwPageHeader,
  PageChromeSlot,
  PageChromeSlots,
  PageTitleStack,
} from 'kit/components/assemblies';
import { LwButton, LwCard, LwPopover } from 'kit/components/primitives';
import RhUiQuestionMarkCircleIcon from '@patternfly/react-icons/dist/esm/icons/rh-ui-question-mark-circle-icon';
import { useManifestUpload } from './hooks/useManifestUpload';
import AnalysisProgress from './components/AnalysisProgress';
import ManifestFormatPopover from './components/ManifestFormatPopover';
import GenerateSbomPopover from './components/GenerateSbomPopover';
import PreviousUploadsTable from './components/PreviousUploadsTable';
import FileUploadCard from '../components/FileUploadCard';
import '../../../../styles/lightwell-lens.scss';
import { useLightwellRootPath } from '../../../Hooks/Lightwell/navigation/useLightwellRootPath';

const DROP_LAST_CHROME_SEGMENT_OPTIONS = { dropLastChromeSegment: true };

const ManifestUpload = () => {
  // On by default; the user can switch it off before uploading (LWLP-5316).
  const [trackOnUpload, setTrackOnUpload] = useState(true);
  const { uploadProps } = useManifestUpload({ trackOnUpload });
  const { step, reportUUID, file, fileError, processError, onDropAccepted, onRetry } = uploadProps;
  const showProgress = step === 'uploading' || step === 'analyzing' || !!processError;

  const rootPath = useLightwellRootPath();
  const appBreadcrumbsEnabled = useFlag('platform.chrome.app-breadcrumbs');
  const breadcrumbs = useMemo(
    () => [{ pathname: `${rootPath}/lens`, title: 'Lightwell Lens' }],
    [rootPath],
  );

  useRemoteHook({
    scope: 'chrome',
    module: './breadcrumbs/useReplaceBreadcrumbs',
    args: appBreadcrumbsEnabled ? [breadcrumbs, DROP_LAST_CHROME_SEGMENT_OPTIONS] : [[]],
  });

  return (
    <>
      <LwPageHeader hero>
        <PageChromeSlots>
          <PageChromeSlot>
            <PageTitleStack
              title='Lens'
              description='Get an analysis of your stack against the Lightwell Network catalog to immediately surface missing components, alternative options, and compatibility insights.'
              ouiaId='lightwell-coverage-header'
            />
          </PageChromeSlot>
          <PageChromeSlot>
            {showProgress ? (
              <LwCard isGlass={false}>
                <CardBody>
                  <AnalysisProgress
                    step={step}
                    reportUUID={reportUUID}
                    processError={processError}
                    onRetry={onRetry}
                  />
                </CardBody>
              </LwCard>
            ) : (
              <FileUploadCard
                title='Select your manifest file'
                action={<ManifestFormatPopover />}
                file={file}
                fileError={fileError}
                onDropAccepted={onDropAccepted}
                footer={
                  // Row host earns its place: keeps the help icon on the switch's line,
                  // vertically centred. Equal 24px above (dropzone) and below (card padding).
                  <div className='lightwell-lens-track-on-upload'>
                    <Switch
                      id='lens-track-on-upload-switch'
                      label='Keep file and track improvements'
                      isChecked={trackOnUpload}
                      onChange={(_event, checked) => setTrackOnUpload(checked)}
                      ouiaId='lens-track-on-upload-switch'
                    />
                    <LwPopover
                      hasHeader='Get notified when coverage improves'
                      hasBody='Lightwell Network adds packages regularly. We can email you when more of the packages in this file have a match.'
                      hasTrigger={
                        // Same look as PF's FormGroupLabelHelp: plain button, no padding,
                        // rh-ui question-mark icon at the default size (the subtle colour
                        // comes from PF's no-padding plain style). FormGroupLabelHelp renders
                        // a <span>; this stays a native <button>.
                        <LwButton
                          variant='plain'
                          hasNoPadding
                          aria-label='About tracking improvements'
                          icon={<RhUiQuestionMarkCircleIcon />}
                        />
                      }
                    />
                  </div>
                }
              />
            )}
          </PageChromeSlot>
        </PageChromeSlots>
        <PageChromeSlots>
          <PageChromeSlot>
            <Content>
              Supported formats: CSV, CycloneDX, SPDX, POM, requirements.txt
              <br />
              Analysis of a pom.xml is not accurate by itself, because it does not include all
              dependencies.
              <br />
              Upload an SBOM for a more accurate analysis. <GenerateSbomPopover />
              <br />
              File size limit: Up to 10MB for POM files. Up to 15MB for all other supported formats.
            </Content>
          </PageChromeSlot>
        </PageChromeSlots>
      </LwPageHeader>

      <PageSection aria-label='Tracked Lens files' hasBodyWrapper={false}>
        <LwCard>
          <CardBody>
            <PreviousUploadsTable />
          </CardBody>
        </LwCard>
      </PageSection>
    </>
  );
};

export default ManifestUpload;
