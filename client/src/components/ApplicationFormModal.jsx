import ApplicationForm from './ApplicationForm';
import Modal from './Modal';

export default function ApplicationFormModal({ application, onClose }) {
  return (
    <Modal title={application ? `Edit ${application.company}` : 'Add application'} onClose={onClose}>
      <ApplicationForm application={application} onDone={onClose} onCancel={onClose} />
    </Modal>
  );
}
