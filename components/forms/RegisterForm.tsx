"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Resolver, useForm } from "react-hook-form";
import { z } from "zod";

import { useAuthCopy } from "@/components/auth/AuthFrame";
import { useTenantConfig } from "@/components/tenant/TenantConfigProvider";
import { Form, FormControl } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SelectItem } from "@/components/ui/select";
import { GenderOptions, PatientFormDefaultValues } from "@/constants";
import { registerPatient } from "@/lib/actions/patient.actions";
import { PatientFormValidation } from "@/lib/validation";

import "react-datepicker/dist/react-datepicker.css";
import "react-phone-number-input/style.css";
import CustomFormField, { FormFieldType } from "../CustomFormField";
import { FileUploader } from "../FileUploader";

type DoctorOption = { name: string; image: string; specialty?: string; department?: string };
type PatientValues = z.infer<typeof PatientFormValidation>;
type PatientFieldName = keyof PatientValues;

const WIZARD_FIELDS: PatientFieldName[][] = [
  ["name", "birthDate", "gender", "occupation"],
  ["email", "phone", "address", "emergencyContactName", "emergencyContactNumber"],
  ["primaryPhysician", "insuranceProvider", "insurancePolicyNumber", "allergies", "currentMedication", "familyMedicalHistory", "pastMedicalHistory"],
  ["identificationType", "identificationNumber", "identificationDocument"],
  ["treatmentConsent", "disclosureConsent", "privacyConsent"],
  [],
];

const RegisterForm = ({
  user,
  doctors,
  variant = "legacy",
}: {
  user: User;
  doctors: DoctorOption[];
  variant?: "legacy" | "night-ward";
}) => {
  const router = useRouter();
  const copy = useAuthCopy();
  const tenantConfig = useTenantConfig();
  const [isLoading, setIsLoading] = useState(false);
  const [step, setStep] = useState(0);

  const form = useForm<PatientValues>({
    resolver: zodResolver(PatientFormValidation) as Resolver<PatientValues>,
    defaultValues: {
      ...PatientFormDefaultValues,
      name: user.name,
      email: user.email,
      phone: user.phone,
      identificationType: tenantConfig.registration.identificationTypes[0],
    },
  });

  const onSubmit = async (values: PatientValues) => {
    setIsLoading(true);
    try {
      let formData: FormData | undefined;
      if (values.identificationDocument?.length) {
        formData = new FormData();
        formData.append("blobFile", values.identificationDocument[0]);
        formData.append("fileName", values.identificationDocument[0].name);
      }

      const patient: RegisterUserParams = {
        birthDate: new Date(values.birthDate),
        gender: values.gender,
        address: values.address,
        occupation: values.occupation,
        emergencyContactName: values.emergencyContactName,
        emergencyContactNumber: values.emergencyContactNumber,
        primaryPhysician: values.primaryPhysician,
        insuranceProvider: values.insuranceProvider,
        insurancePolicyNumber: values.insurancePolicyNumber,
        allergies: values.allergies,
        currentMedication: values.currentMedication,
        familyMedicalHistory: values.familyMedicalHistory,
        pastMedicalHistory: values.pastMedicalHistory,
        identificationType: values.identificationType,
        identificationNumber: values.identificationNumber,
        identificationDocument: formData,
        treatmentConsent: values.treatmentConsent,
        disclosureConsent: values.disclosureConsent,
        privacyConsent: values.privacyConsent,
      };

      const result = await registerPatient(patient);
      if (!result.success) {
        window.alert(result.error);
        return;
      }
      router.push("/patients/" + user.$id + "/dashboard");
    } catch (error) {
      console.error("Registration submission failed:", error);
      window.alert(copy.registrationFailure);
    } finally {
      setIsLoading(false);
    }
  };

  const moveForward = async () => {
    const valid = await form.trigger(WIZARD_FIELDS[step], { shouldFocus: true });
    if (valid) setStep((current) => Math.min(current + 1, 5));
  };

  if (variant === "night-ward") {
    const values = form.getValues();
    return (
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="authv2-form authv2-wizard">
          <nav className="authv2-stepper" aria-label={copy.review}>
            {copy.wizardSteps.map((label, index) => (
              <span
                key={label}
                className={index === step ? "authv2-step authv2-step-current" : index < step ? "authv2-step authv2-step-done" : "authv2-step"}
                aria-current={index === step ? "step" : undefined}
              >
                <span>{index + 1}</span>
                {label}
              </span>
            ))}
          </nav>
          <p className="authv2-field-hint">{copy.step} {step + 1} {copy.of} 6</p>

          {step === 0 && (
            <section className="authv2-wizard-section" aria-labelledby="wizard-about">
              <h3 id="wizard-about">{copy.aboutYou}</h3>
              <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="name" label={copy.fullName} placeholder={copy.fullName} />
              <div className="authv2-field-grid">
                <CustomFormField fieldType={FormFieldType.DATE_PICKER} control={form.control} name="birthDate" label={copy.dateOfBirth} />
                <CustomFormField
                  fieldType={FormFieldType.SKELETON}
                  control={form.control}
                  name="gender"
                  label={copy.gender}
                  renderSkeleton={(field) => (
                    <FormControl>
                      <RadioGroup className="authv2-radio-group" onValueChange={field.onChange} defaultValue={field.value}>
                        {GenderOptions.map((option) => (
                          <div key={option} className="authv2-radio-option">
                            <RadioGroupItem value={option} id={"auth-gender-" + option} />
                            <Label htmlFor={"auth-gender-" + option}>{option}</Label>
                          </div>
                        ))}
                      </RadioGroup>
                    </FormControl>
                  )}
                />
              </div>
              <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="occupation" label={copy.occupation} placeholder={copy.occupation} />
            </section>
          )}

          {step === 1 && (
            <section className="authv2-wizard-section" aria-labelledby="wizard-contact">
              <h3 id="wizard-contact">{copy.contact}</h3>
              <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="email" label={copy.email} placeholder="you@example.com" />
              <CustomFormField fieldType={FormFieldType.PHONE_INPUT} control={form.control} name="phone" label={copy.phone} placeholder="+254 7XX XXX XXX" />
              <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="address" label={copy.address} placeholder={copy.address} />
              <div className="authv2-field-grid">
                <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="emergencyContactName" label={copy.emergencyName} placeholder={copy.emergencyName} />
                <CustomFormField fieldType={FormFieldType.PHONE_INPUT} control={form.control} name="emergencyContactNumber" label={copy.emergencyPhone} placeholder="+254 7XX XXX XXX" />
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="authv2-wizard-section" aria-labelledby="wizard-medical">
              <h3 id="wizard-medical">{copy.medical}</h3>
              <CustomFormField fieldType={FormFieldType.SELECT} control={form.control} name="primaryPhysician" label={copy.physician} placeholder={copy.physician}>
                {doctors.map((doctor) => (
                  <SelectItem key={doctor.name} value={doctor.name}>
                    <span>
                      {doctor.name}
                      {doctor.specialty || doctor.department ? " · " + (doctor.specialty || doctor.department) : ""}
                    </span>
                  </SelectItem>
                ))}
              </CustomFormField>
              <div className="authv2-field-grid">
                <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="insuranceProvider" label={copy.insuranceProvider} placeholder={copy.insuranceProvider} />
                <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="insurancePolicyNumber" label={copy.insuranceNumber} placeholder={copy.insuranceNumber} />
              </div>
              <div className="authv2-field-grid">
                <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="allergies" label={copy.allergies} placeholder={copy.allergies} />
                <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="currentMedication" label={copy.medications} placeholder={copy.medications} />
              </div>
              <div className="authv2-field-grid">
                <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="familyMedicalHistory" label={copy.familyHistory} placeholder={copy.familyHistory} />
                <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="pastMedicalHistory" label={copy.pastHistory} placeholder={copy.pastHistory} />
              </div>
            </section>
          )}

          {step === 3 && (
            <section className="authv2-wizard-section" aria-labelledby="wizard-document">
              <h3 id="wizard-document">{copy.idDocument}</h3>
              <CustomFormField fieldType={FormFieldType.SELECT} control={form.control} name="identificationType" label={copy.idType} placeholder={copy.idType}>
                {tenantConfig.registration.identificationTypes.map((type) => <SelectItem key={type} value={type}>{type}</SelectItem>)}
              </CustomFormField>
              <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="identificationNumber" label={copy.idNumber} placeholder={copy.idNumber} />
              <div className="authv2-upload">
                <p className="authv2-label">{copy.uploadTitle}</p>
                <CustomFormField
                  fieldType={FormFieldType.SKELETON}
                  control={form.control}
                  name="identificationDocument"
                  label=""
                  renderSkeleton={(field) => (
                    <FormControl>
                      <div>
                        <FileUploader files={field.value} onChange={field.onChange} labels={{ browse: copy.uploadBrowse, dragDrop: copy.uploadDragDrop, restrictions: copy.uploadRestrictions, pdfSelected: copy.pdfSelected, fileTooLarge: copy.fileTooLarge, fileTypeInvalid: copy.fileTypeInvalid, uploadAlt: copy.uploadAlt, selectedDocumentAlt: copy.selectedDocumentAlt }} />
                        {field.value?.[0] && (
                          <p className="authv2-field-hint">
                            {copy.selectedFile}: {field.value[0].name} · {(field.value[0].size / (1024 * 1024)).toFixed(1)} MB
                          </p>
                        )}
                      </div>
                    </FormControl>
                  )}
                />
                <p className="authv2-field-hint">{copy.uploadHint}</p>
              </div>
            </section>
          )}

          {step === 4 && (
            <section className="authv2-wizard-section" aria-labelledby="wizard-consents">
              <h3 id="wizard-consents">{copy.consents}</h3>
              <p className="authv2-field-hint">{copy.reviewPrompt}</p>
              <CustomFormField fieldType={FormFieldType.CHECKBOX} control={form.control} name="treatmentConsent" label={copy.treatmentConsent} />
              <CustomFormField fieldType={FormFieldType.CHECKBOX} control={form.control} name="disclosureConsent" label={copy.disclosureConsent} />
              <CustomFormField fieldType={FormFieldType.CHECKBOX} control={form.control} name="privacyConsent" label={copy.privacyConsent} />
            </section>
          )}

          {step === 5 && (
            <section className="authv2-wizard-section" aria-labelledby="wizard-review">
              <h3 id="wizard-review">{copy.review}</h3>
              <p className="authv2-field-hint">{copy.reviewPrompt}</p>
              <dl className="authv2-review-list">
                <div><dt>{copy.reviewPersonal}</dt><dd>{values.name} · {values.birthDate instanceof Date ? values.birthDate.toLocaleDateString() : ""} · {values.gender}</dd></div>
                <div><dt>{copy.reviewContact}</dt><dd>{values.email} · {values.phone} · {values.address}</dd></div>
                <div><dt>{copy.physician}</dt><dd>{values.primaryPhysician}</dd></div>
                <div><dt>{copy.reviewDocument}</dt><dd>{values.identificationType} · {values.identificationNumber} · {values.identificationDocument?.[0]?.name || copy.noFile}</dd></div>
                <div><dt>{copy.consents}</dt><dd>{[values.treatmentConsent, values.disclosureConsent, values.privacyConsent].filter(Boolean).length} / 3</dd></div>
              </dl>
            </section>
          )}

          <div className="authv2-wizard-actions">
            <button type="button" className="authv2-secondary" onClick={() => setStep((current) => Math.max(0, current - 1))} disabled={step === 0}>{copy.back}</button>
            {step < 5 ? (
              <button type="button" className="authv2-primary authv2-next" onClick={moveForward}>{copy.next}</button>
            ) : (
              <button type="submit" className="authv2-primary authv2-next" disabled={isLoading}>{isLoading ? copy.sending : copy.submit}</button>
            )}
          </div>
        </form>
      </Form>
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 space-y-12">
        <section className="space-y-4"><h1 className="header">Welcome 👋</h1><p className="text-dark-700">Let us know more about yourself.</p></section>
        <section className="space-y-6">
          <div className="mb-9 space-y-1"><h2 className="sub-header">Personal Information</h2></div>
          <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="name" placeholder="John Doe" iconSrc="/assets/icons/user.svg" iconAlt="user" />
          <div className="flex flex-col gap-6 xl:flex-row">
            <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="email" label="Email address" placeholder="johndoe@gmail.com" iconSrc="/assets/icons/email.svg" iconAlt="email" />
            <CustomFormField fieldType={FormFieldType.PHONE_INPUT} control={form.control} name="phone" label="Phone Number" placeholder="Phone number" />
          </div>
          <div className="flex flex-col gap-6 xl:flex-row">
            <CustomFormField fieldType={FormFieldType.DATE_PICKER} control={form.control} name="birthDate" label="Date of birth" />
            <CustomFormField fieldType={FormFieldType.SKELETON} control={form.control} name="gender" label="Gender" renderSkeleton={(field) => (
              <FormControl><RadioGroup className="flex h-11 gap-6 xl:justify-between" onValueChange={field.onChange} defaultValue={field.value}>
                {GenderOptions.map((option, i) => <div key={option + i} className="radio-group"><RadioGroupItem value={option} id={option} /><Label htmlFor={option} className="cursor-pointer">{option}</Label></div>)}
              </RadioGroup></FormControl>
            )} />
          </div>
          <div className="flex flex-col gap-6 xl:flex-row">
            <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="address" label="Address" placeholder="Your residential address" />
            <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="occupation" label="Occupation" placeholder="Your occupation" />
          </div>
          <div className="flex flex-col gap-6 xl:flex-row">
            <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="emergencyContactName" label="Emergency contact name" placeholder="Guardian's name" />
            <CustomFormField fieldType={FormFieldType.PHONE_INPUT} control={form.control} name="emergencyContactNumber" label="Emergency contact number" placeholder="Phone number" />
          </div>
        </section>
        <section className="space-y-6">
          <div className="mb-9 space-y-1"><h2 className="sub-header">Medical Information</h2></div>
          <CustomFormField fieldType={FormFieldType.SELECT} control={form.control} name="primaryPhysician" label="Primary care physician" placeholder="Select a physician">
            {doctors.map((doctor, i) => <SelectItem key={doctor.name + i} value={doctor.name}><div className="flex cursor-pointer items-center gap-2"><Image src={doctor.image} width={32} height={32} alt={doctor.name} className="rounded-full border border-dark-500" /><p>{doctor.name}</p></div></SelectItem>)}
          </CustomFormField>
          <div className="flex flex-col gap-6 xl:flex-row">
            <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="insuranceProvider" label="Insurance provider" placeholder="Insurance provider" />
            <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="insurancePolicyNumber" label="Insurance policy number" placeholder="Policy number" />
          </div>
          <div className="flex flex-col gap-6 xl:flex-row">
            <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="allergies" label="Allergies (if any)" placeholder="List known allergies" />
            <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="currentMedication" label="Current medications" placeholder="List current medications" />
          </div>
          <div className="flex flex-col gap-6 xl:flex-row">
            <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="familyMedicalHistory" label="Family medical history (if relevant)" placeholder="Relevant family medical history" />
            <CustomFormField fieldType={FormFieldType.TEXTAREA} control={form.control} name="pastMedicalHistory" label="Past medical history" placeholder="Relevant past medical history" />
          </div>
        </section>
        <section className="space-y-6">
          <div className="mb-9 space-y-1"><h2 className="sub-header">Identification and Verification</h2></div>
          <CustomFormField fieldType={FormFieldType.SELECT} control={form.control} name="identificationType" label="Identification Type" placeholder="Select identification type">
            {tenantConfig.registration.identificationTypes.map((type) => <SelectItem key={type} value={type}>{type}</SelectItem>)}
          </CustomFormField>
          <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="identificationNumber" label="Identification Number" placeholder="Identification number" />
          <CustomFormField fieldType={FormFieldType.SKELETON} control={form.control} name="identificationDocument" label="Scanned Copy of Identification Document" renderSkeleton={(field) => <FormControl><FileUploader files={field.value} onChange={field.onChange} labels={{ browse: copy.uploadBrowse, dragDrop: copy.uploadDragDrop, restrictions: copy.uploadRestrictions, pdfSelected: copy.pdfSelected, uploadAlt: copy.uploadAlt, selectedDocumentAlt: copy.selectedDocumentAlt, fileTooLarge: copy.fileTooLarge, fileTypeInvalid: copy.fileTypeInvalid }} /></FormControl>} />
        </section>
        <section className="space-y-6">
          <div className="mb-9 space-y-1"><h2 className="sub-header">Consent and Privacy</h2></div>
          <CustomFormField fieldType={FormFieldType.CHECKBOX} control={form.control} name="treatmentConsent" label="I consent to receive treatment for my health condition." />
          <CustomFormField fieldType={FormFieldType.CHECKBOX} control={form.control} name="disclosureConsent" label="I consent to the use and disclosure of my health information for treatment purposes." />
          <CustomFormField fieldType={FormFieldType.CHECKBOX} control={form.control} name="privacyConsent" label="I acknowledge that I have reviewed and agree to the privacy policy." />
        </section>
        <button type="submit" disabled={isLoading} className="rounded-lg bg-green-600 p-3 font-semibold text-white disabled:opacity-50">{isLoading ? "Submitting…" : "Submit and Continue"}</button>
      </form>
    </Form>
  );
};

export default RegisterForm;
