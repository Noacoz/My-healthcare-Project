"use client";

import Image from "next/image";
import React, { useCallback } from "react";
import { useDropzone } from "react-dropzone";

import { convertFileToUrl } from "@/lib/utils";

type FileUploaderLabels = {
  browse: string;
  dragDrop: string;
  restrictions: string;
  pdfSelected: string;
  uploadAlt: string;
  selectedDocumentAlt: string;
  fileTooLarge: string;
  fileTypeInvalid: string;
};

type FileUploaderProps = {
  files: File[] | undefined;
  onChange: (files: File[]) => void;
  labels?: FileUploaderLabels;
};

const MAX_FILE_SIZE = 10 * 1024 * 1024;

export const FileUploader = ({ files, onChange, labels }: FileUploaderProps) => {
  const copy: FileUploaderLabels = labels ?? {
    browse: "Click to upload",
    dragDrop: "or drag and drop",
    restrictions: "PDF, JPG, JPEG or PNG (maximum 10 MB)",
    pdfSelected: "PDF document selected",
    uploadAlt: "Upload document",
    selectedDocumentAlt: "Selected identification document",
    fileTooLarge: "File is larger than the 10 MB limit.",
    fileTypeInvalid: "This file type is not supported.",
  };

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      onChange(acceptedFiles.slice(0, 1));
    },
    [onChange]
  );

  const {
    getRootProps,
    getInputProps,
    fileRejections,
  } = useDropzone({
    onDrop,
    multiple: false,
    maxFiles: 1,
    maxSize: MAX_FILE_SIZE,
    accept: {
      "application/pdf": [".pdf"],
      "image/jpeg": [".jpg", ".jpeg"],
      "image/png": [".png"],
    },
  });

  const selectedFile = files?.[0];
  const isPdf = selectedFile?.type === "application/pdf";
  const rejectionCode = fileRejections[0]?.errors[0]?.code;
  const rejectionMessage =
    rejectionCode === "file-too-large"
      ? copy.fileTooLarge
      : rejectionCode === "file-invalid-type"
        ? copy.fileTypeInvalid
        : fileRejections[0]?.errors[0]?.message;

  return (
    <div>
      <div {...getRootProps()} className="file-upload">
        <input {...getInputProps()} />

        {selectedFile ? (
          isPdf ? (
            <div className="flex flex-col items-center gap-3 p-6">
              <Image
                src="/assets/icons/upload.svg"
                width={40}
                height={40}
                alt={copy.pdfSelected}
              />
              <p className="text-14-regular break-all">
                {selectedFile.name}
              </p>
              <p className="text-12-regular">{copy.pdfSelected}</p>
            </div>
          ) : (
            <Image
              src={convertFileToUrl(selectedFile)}
              width={1000}
              height={1000}
              alt={copy.selectedDocumentAlt}
              className="max-h-[400px] overflow-hidden object-cover"
            />
          )
        ) : (
          <>
            <Image
              src="/assets/icons/upload.svg"
              width={40}
              height={40}
              alt={copy.uploadAlt}
            />
            <div className="file-upload_label">
              <p className="text-14-regular">
                <span className="text-green-500">{copy.browse} </span>
                {copy.dragDrop}
              </p>
              <p className="text-12-regular">
                {copy.restrictions}
              </p>
            </div>
          </>
        )}
      </div>

      {rejectionMessage && (
        <p className="text-12-regular mt-2 text-red-500">
          {rejectionMessage}
        </p>
      )}
    </div>
  );
};
